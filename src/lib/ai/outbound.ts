import { lookup } from "node:dns";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent } from "undici";

const defaultOrigins = [
  "https://api.openai.com",
  "https://generativelanguage.googleapis.com",
];
const maxResponseBytes = 24 * 1024 * 1024;

function isPublicAddress(value: string): boolean {
  const address = ipaddr.process(value);
  return (
    address.range() === "unicast" &&
    (!(address instanceof ipaddr.IPv6) || address.match(ipaddr.IPv6.parse("2000::"), 3))
  );
}

const lookupPublicAddress: LookupFunction = (hostname, options, callback) => {
  // Supply the checked DNS results directly to the socket connection.
  lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, []);
    if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
      return callback(new Error("AI 请求目标必须解析到公网地址"), []);
    }
    if (options.all) return callback(null, addresses);
    const [{ address, family }] = addresses;
    callback(null, address, family);
  });
};

const dispatcher = new Agent({ connect: { lookup: lookupPublicAddress } });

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

export function parseAiProviderUrl(value: string): URL {
  const url = parsePublicHttpsUrl(value);
  const configuredOrigins = (process.env.REFBOX_AI_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim());
  if (![...defaultOrigins, ...configuredOrigins].includes(url.origin)) {
    throw new Error("该 AI 渠道域名未加入站点的出站白名单");
  }
  if (url.search) throw new Error("AI 渠道 Base URL 不能包含查询参数");
  return url;
}

export async function fetchAiResponse(
  value: string,
  init: RequestInit,
  purpose: "provider" | "image" = "provider"
): Promise<Response> {
  const url = purpose === "image" ? parsePublicHttpsUrl(value) : parseAiProviderUrl(value);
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
