import type { LookupAddress, LookupOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent } from "undici";
import { getAiAllowedOrigins, normalizeAllowedOriginsList } from "@/lib/settings";

const maxResponseBytes = 24 * 1024 * 1024;
const fakeIpNetwork = ipaddr.IPv4.parse("198.18.0.0");

function isPublicAddress(value: string): boolean {
  const address = ipaddr.process(value);
  return (
    address.range() === "unicast" &&
    (!(address instanceof ipaddr.IPv6) || address.match(ipaddr.IPv6.parse("2000::"), 3))
  );
}

async function resolveWithPublicDns(hostname: string, family?: LookupOptions["family"]) {
  const recordTypes = [
    { type: 1, family: 4, label: "IPv4" },
    { type: 28, family: 6, label: "IPv6" },
  ].filter((record) => !family || family === record.family || family === record.label);
  const answers = await Promise.all(recordTypes.map(async ({ type: recordType }): Promise<LookupAddress[]> => {
    const url = new URL("https://cloudflare-dns.com/dns-query");
    url.searchParams.set("name", hostname);
    url.searchParams.set("type", String(recordType));
    const response = await fetch(url, {
      headers: { Accept: "application/dns-json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("AI 渠道的公共 DNS 查询失败");
    }
    const result = (await response.json()) as {
      Status: number;
      Answer?: Array<{ type: number; data: string }>;
    };
    if (result.Status !== 0) return [];
    return (result.Answer ?? [])
      .filter(({ type }) => type === recordType)
      .map(({ data }) => ({ address: data, family: isIP(data) }));
  }));
  return answers.flat();
}

async function lookupAiAddresses(hostname: string, options: LookupOptions) {
  let addresses = await lookup(hostname, { ...options, all: true });
  if (
    addresses.length > 0 &&
    process.env.NODE_ENV === "development" &&
    process.env.REFBOX_AI_DEV_DOH === "true" &&
    addresses.every(({ address }) => {
      const ip = ipaddr.process(address);
      return ip instanceof ipaddr.IPv4 && ip.match(fakeIpNetwork, 15);
    })
  ) {
    addresses = await resolveWithPublicDns(hostname, options.family);
  }
  if (
    addresses.length === 0 ||
    addresses.some(({ address, family }) => !family || !isPublicAddress(address))
  ) {
    throw new Error("AI 请求目标必须解析到公网地址");
  }
  return addresses;
}

const lookupPublicAddress: LookupFunction = (hostname, options, callback) => {
  // Supply the checked DNS results directly to the socket connection.
  void lookupAiAddresses(hostname, options).then((addresses) => {
    if (options.all) {
      callback(null, addresses);
    } else {
      const [{ address, family }] = addresses;
      callback(null, address, family);
    }
  }, (error: Error) => callback(error, []));
};

const dispatcher = new Agent({
  connect: { lookup: lookupPublicAddress },
  headersTimeout: 0,
  bodyTimeout: 0,
});

function parsePublicHttpsUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
    !url.hostname.includes(".")
  ) {
    throw new Error("AI 请求地址必须使用 HTTPS 公网域名");
  }
  return url;
}

function checkAiProviderOrigin(url: URL): void {
  const envOrigins = normalizeAllowedOriginsList(
    (process.env.REFBOX_AI_ALLOWED_ORIGINS ?? "").split(",")
  );
  let siteOrigins: string[] = [];
  try {
    siteOrigins = getAiAllowedOrigins();
  } catch {
    // ignore if DB is not available in isolated unit tests
  }

  const strictWhitelist = Array.from(new Set([...envOrigins, ...siteOrigins]));
  if (strictWhitelist.length > 0 && !strictWhitelist.includes(url.origin)) {
    throw new Error("该 AI 渠道域名未加入站点的出站白名单");
  }
}

export function parseAiProviderUrl(value: string): URL {
  const url = parsePublicHttpsUrl(value);
  if (url.search) throw new Error("AI 渠道 Base URL 不能包含查询参数");
  checkAiProviderOrigin(url);
  return url;
}

export async function fetchAiResponse(
  value: string,
  init: RequestInit,
  purpose: "provider" | "image" = "provider"
): Promise<Response> {
  const url = parsePublicHttpsUrl(value);
  if (purpose === "provider") checkAiProviderOrigin(url);
  const options = { ...init, cache: "no-store", redirect: "error", dispatcher } as const;
  const response = await fetch(url, options);
  if (!response.body) return response;
  if (Number(response.headers.get("content-length")) > maxResponseBytes) {
    await response.body.cancel();
    throw new Error("AI 上游响应超过大小限制");
  }

  let received = 0;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxResponseBytes) {
        throw new Error("AI 上游响应超过大小限制");
      }
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
