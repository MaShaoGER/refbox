import { fetchAiResponse, parseAiProviderUrl } from "./outbound";
import {
  buildAssistPrompts,
  buildGenerationPrompt,
  consumeSseDataStream,
  createLinkedTimeoutSignal,
  parseAssistResultPayload,
} from "./prompt-builder";
import {
  DEFAULT_OPENAI_BASE_URL,
  type DecryptedAiProvider,
  type DriverAssistInput,
  type DriverAssistResult,
  type DriverGenerateInput,
  type DriverGenerateResult,
  type DriverProviderTestResult,
} from "./types";

export function normalizeOpenAiBaseUrl(baseUrl?: string | null): string {
  const raw = (baseUrl || "").trim() || DEFAULT_OPENAI_BASE_URL;
  const url = parseAiProviderUrl(raw);
  return url.pathname === "/" ? `${url.origin}/v1` : url.href.replace(/\/+$/, "");
}

async function readErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `HTTP ${res.status} ${res.statusText}`;
  try {
    const json = JSON.parse(text) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof json.error === "string") return json.error;
    if (json.error?.message) return json.error.message;
    if (json.message) return json.message;
  } catch {
    // ignore
  }
  return text.slice(0, 300);
}

function aspectRatioToOpenAiSize(
  aspectRatio: string | null | undefined,
  modelId: string
): string {
  const isDallE3 = modelId.toLowerCase().includes("dall-e-3");
  switch (aspectRatio?.trim()) {
    case "3:4":
    case "2:3":
    case "4:5":
    case "9:16":
      return isDallE3 ? "1024x1792" : "1024x1536";
    case "4:3":
    case "3:2":
    case "16:9":
    case "21:9":
      return isDallE3 ? "1792x1024" : "1536x1024";
    case "1:1":
    default:
      return "1024x1024";
  }
}

export async function testOpenAiConnection(params: {
  baseUrl?: string | null;
  apiKey: string;
  model?: string | null;
}): Promise<DriverProviderTestResult> {
  const start = Date.now();
  try {
    const v1 = normalizeOpenAiBaseUrl(params.baseUrl);
    const res = await fetchAiResponse(`${v1}/models`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        data?: Array<{ id?: string }>;
      };
      const models = Array.from(
        new Set(
          (data.data ?? [])
            .map((m) => (m.id || "").trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b));
      return {
        ok: true,
        message: `连接成功，已发现 ${models.length} 个模型`,
        latencyMs: Date.now() - start,
        detectedModels: models.slice(0, 500),
      };
    }

    // Some OpenAI-compatible proxies disable GET /models; fallback to lightweight chat ping if model provided
    if (res.status === 404 && params.model?.trim()) {
      await res.body?.cancel();
      const ping = await fetchAiResponse(`${v1}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify({
          model: params.model.trim(),
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 4,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (ping.ok) {
        await ping.body?.cancel();
        return {
          ok: true,
          message: "连接成功（已通过对话接口完成鉴权验证）",
          latencyMs: Date.now() - start,
        };
      }
      const pingMsg = await readErrorMessage(ping);
      return {
        ok: false,
        message: `接口验证失败 (${ping.status}): ${pingMsg}`,
        latencyMs: Date.now() - start,
      };
    }

    const msg = await readErrorMessage(res);
    return {
      ok: false,
      message: `接口返回错误 (${res.status}): ${msg}`,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "连接 OpenAI 兼容接口失败",
      latencyMs: Date.now() - start,
    };
  }
}

async function fetchRemoteImageUrl(
  urlStr: string,
  signal?: AbortSignal
): Promise<{
  imageBuffer: Buffer;
  mimeType: string;
}> {
  const imgRes = await fetchAiResponse(
    urlStr,
    signal ? { signal } : {},
    "image"
  );
  if (!imgRes.ok) {
    throw new Error(`下载生成结果图片失败 (${imgRes.status})`);
  }
  const contentType = imgRes.headers.get("content-type") || "image/png";
  const arr = await imgRes.arrayBuffer();
  return {
    imageBuffer: Buffer.from(arr),
    mimeType: contentType.split(";")[0]?.trim() || "image/png",
  };
}

async function resolveImageDataItem(
  item: {
    b64_json?: string;
    url?: string;
    revised_prompt?: string;
  },
  signal?: AbortSignal
): Promise<DriverGenerateResult> {
  if (item.b64_json) {
    return {
      imageBuffer: Buffer.from(item.b64_json, "base64"),
      mimeType: "image/png",
      revisedPrompt: item.revised_prompt,
    };
  }
  if (item.url) {
    const fetched = await fetchRemoteImageUrl(item.url, signal);
    return {
      ...fetched,
      revisedPrompt: item.revised_prompt,
    };
  }
  throw new Error("OpenAI 兼容接口未返回图像内容");
}

function extractTextFromMessageContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object") {
          const rec = part as Record<string, unknown>;
          if (typeof rec.text === "string") return rec.text;
          if (rec.image_url && typeof rec.image_url === "object") {
            const url = (rec.image_url as { url?: unknown }).url;
            if (typeof url === "string") return url;
          }
          if (typeof rec.url === "string") return rec.url;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function collectChatImagesFromPayload(payload: unknown): {
  b64?: string;
  mimeType?: string;
  text: string;
} {
  if (!payload || typeof payload !== "object") return { text: "" };
  const root = payload as {
    choices?: Array<{
      message?: {
        content?: unknown;
        images?: Array<{
          b64_json?: string;
          url?: string;
          image_url?: { url?: string };
        }>;
      };
      delta?: {
        content?: unknown;
        images?: Array<{
          b64_json?: string;
          url?: string;
          image_url?: { url?: string };
        }>;
      };
    }>;
    data?: Array<{ b64_json?: string; url?: string }>;
  };

  // Support OpenAI-style { data: [...] } returned inside chat wrapper
  if (Array.isArray(root.data) && root.data[0]) {
    if (root.data[0].b64_json) {
      return { b64: root.data[0].b64_json, mimeType: "image/png", text: "" };
    }
    if (root.data[0].url) {
      return { text: root.data[0].url };
    }
  }

  const choice = root.choices?.[0];
  const msgObj = choice?.message ?? choice?.delta;
  const images = msgObj?.images;
  if (Array.isArray(images)) {
    for (const img of images) {
      if (img?.b64_json) {
        return { b64: img.b64_json, mimeType: "image/png", text: "" };
      }
      const candidate = img?.image_url?.url ?? img?.url;
      if (typeof candidate === "string" && candidate.trim()) {
        return { text: candidate.trim() };
      }
    }
  }

  return { text: extractTextFromMessageContent(msgObj?.content) };
}

async function resolveImageFromText(
  raw: string,
  signal?: AbortSignal
): Promise<DriverGenerateResult | null> {
  // 1. Check data URI (data:image/...;base64,...)
  const dataUriMatch = raw.match(
    /data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)/
  );
  if (dataUriMatch?.[2]) {
    return {
      imageBuffer: Buffer.from(dataUriMatch[2].replace(/\s+/g, ""), "base64"),
      mimeType: dataUriMatch[1] || "image/png",
    };
  }

  // 2. Check Markdown image link ![...](https://...) or bare image URL
  const mdUrlMatch = raw.match(/!\[[^\]]*]\((https?:\/\/[^\s)]+)\)/i);
  const urlCandidate =
    mdUrlMatch?.[1] ?? raw.match(/https?:\/\/[^\s"'<>)]+/i)?.[0];
  if (urlCandidate) {
    return fetchRemoteImageUrl(urlCandidate, signal);
  }
  return null;
}

function extractUpstreamErrorText(payload: Record<string, unknown>): string | null {
  const errField = payload.error;
  if (typeof errField === "string" && errField.trim()) {
    return errField.trim();
  }
  if (errField && typeof errField === "object") {
    const msg = (errField as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg.trim();
  }
  if (typeof payload.message === "string" && payload.message.trim()) {
    return payload.message.trim();
  }
  if (typeof payload.detail === "string" && payload.detail.trim()) {
    return payload.detail.trim();
  }
  return null;
}

async function parseImagesEndpointResponse(
  res: Response,
  opts: {
    endpoint: string;
    modelId: string;
    emptyMessage: string;
    signal?: AbortSignal;
  }
): Promise<DriverGenerateResult> {
  const rawText = await res.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    console.warn("[RefBox AI] Non-JSON response from images endpoint", {
      endpoint: opts.endpoint,
      modelId: opts.modelId,
      status: res.status,
      contentType: res.headers.get("content-type"),
      preview: rawText.slice(0, 500),
    });
    const resolved = await resolveImageFromText(rawText, opts.signal);
    if (resolved) return resolved;
    const preview = rawText.trim().slice(0, 240);
    throw new Error(
      preview
        ? `${opts.emptyMessage}（非 JSON 响应: ${preview}）`
        : `${opts.emptyMessage}（空响应）`
    );
  }

  if (parsed && typeof parsed === "object") {
    const payload = parsed as Record<string, unknown> & {
      data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
    };
    const dataItems = Array.isArray(payload.data)
      ? payload.data.filter((item) => Boolean(item && (item.b64_json || item.url)))
      : [];
    if (dataItems.length > 0) {
      const settled = await Promise.allSettled(
        dataItems.map((item) => resolveImageDataItem(item, opts.signal))
      );
      const candidates = settled.map((outcome) => {
        if (outcome.status === "fulfilled") {
          return {
            imageBuffer: outcome.value.imageBuffer,
            mimeType: outcome.value.mimeType,
            revisedPrompt: outcome.value.revisedPrompt,
          };
        }
        return {
          errorMessage:
            outcome.reason instanceof Error
              ? outcome.reason.message
              : String(outcome.reason || "候选图片下载失败"),
        };
      });
      const firstSuccess = candidates.find((c) => c.imageBuffer && c.mimeType);
      if (firstSuccess && firstSuccess.imageBuffer && firstSuccess.mimeType) {
        return {
          imageBuffer: firstSuccess.imageBuffer,
          mimeType: firstSuccess.mimeType,
          revisedPrompt: firstSuccess.revisedPrompt,
          candidates,
        };
      }
      const firstErr = candidates.find((c) => c.errorMessage)?.errorMessage;
      throw new Error(firstErr || opts.emptyMessage);
    }

    const chatWrapped = collectChatImagesFromPayload(payload);
    if (chatWrapped.b64) {
      return {
        imageBuffer: Buffer.from(chatWrapped.b64, "base64"),
        mimeType: chatWrapped.mimeType || "image/png",
      };
    }
    if (chatWrapped.text) {
      const resolved = await resolveImageFromText(chatWrapped.text, opts.signal);
      if (resolved) return resolved;
    }

    const upstreamMsg = extractUpstreamErrorText(payload);
    console.warn("[RefBox AI] Empty image data from upstream", {
      endpoint: opts.endpoint,
      modelId: opts.modelId,
      status: res.status,
      keys: Object.keys(payload),
      preview: rawText.slice(0, 500),
    });
    if (upstreamMsg) {
      throw new Error(`${opts.emptyMessage}：${upstreamMsg.slice(0, 300)}`);
    }
    const preview = rawText.trim().slice(0, 240);
    throw new Error(
      preview
        ? `${opts.emptyMessage}（上游响应: ${preview}）`
        : opts.emptyMessage
    );
  }

  console.warn("[RefBox AI] Unexpected response payload from images endpoint", {
    endpoint: opts.endpoint,
    modelId: opts.modelId,
    status: res.status,
    preview: rawText.slice(0, 500),
  });
  throw new Error(opts.emptyMessage);
}

class UpstreamHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function generateViaChatCompletions(
  v1: string,
  provider: DecryptedAiProvider,
  modelId: string,
  builtPrompt: string,
  references: DriverGenerateInput["references"],
  signal?: AbortSignal
): Promise<DriverGenerateResult> {
  const contentParts: Array<Record<string, unknown>> = [];
  references.forEach((ref, idx) => {
    const label = (ref.roleLabel || ref.slot || `REF_${idx + 1}`).toUpperCase();
    contentParts.push({ type: "text", text: `[Reference Image ${idx + 1} - ${label}]` });
    contentParts.push({
      type: "image_url",
      image_url: {
        url: `data:${ref.mimeType};base64,${ref.buffer.toString("base64")}`,
      },
    });
  });
  contentParts.push({ type: "text", text: builtPrompt });

  const res = await fetchAiResponse(`${v1}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: modelId,
      messages: [
        {
          role: "user",
          content: references.length > 0 ? contentParts : builtPrompt,
        },
      ],
    }),
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) {
    const msg = await readErrorMessage(res);
    throw new UpstreamHttpError(
      res.status,
      `生图接口调用失败 (${res.status}): ${msg}`
    );
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const bodyText = await res.text();

  // Handle SSE stream chunks if relay forces text/event-stream
  if (contentType.includes("text/event-stream") || bodyText.trimStart().startsWith("data:")) {
    let combined = "";
    for (const line of bodyText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const chunk = trimmed.slice(5).trim();
      if (!chunk || chunk === "[DONE]") continue;
      try {
        const parsed = JSON.parse(chunk);
        const extracted = collectChatImagesFromPayload(parsed);
        if (extracted.b64) {
          return {
            imageBuffer: Buffer.from(extracted.b64, "base64"),
            mimeType: extracted.mimeType || "image/png",
          };
        }
        if (extracted.text) combined += extracted.text;
      } catch {
        // ignore non-json SSE line
      }
    }
    const resolved = await resolveImageFromText(combined, signal);
    if (resolved) return resolved;
    console.warn("[RefBox AI] Empty chat SSE image response", {
      endpoint: "/chat/completions",
      modelId,
      combinedPreview: combined.slice(0, 300),
    });
    throw new Error(
      combined
        ? `模型未返回有效图像: ${combined.slice(0, 200)}`
        : "模型未返回有效图像数据"
    );
  }

  let data: unknown;
  try {
    data = JSON.parse(bodyText);
  } catch {
    const fallbackResolved = await resolveImageFromText(bodyText, signal);
    if (fallbackResolved) return fallbackResolved;
    throw new Error(`无法解析上游响应: ${bodyText.slice(0, 200)}`);
  }

  const extracted = collectChatImagesFromPayload(data);
  if (extracted.b64) {
    return {
      imageBuffer: Buffer.from(extracted.b64, "base64"),
      mimeType: extracted.mimeType || "image/png",
    };
  }
  const resolved = await resolveImageFromText(extracted.text, signal);
  if (resolved) return resolved;

  console.warn("[RefBox AI] Empty chat image response", {
    endpoint: "/chat/completions",
    modelId,
    preview: bodyText.slice(0, 500),
  });
  throw new Error(
    extracted.text
      ? `模型未返回有效图像: ${extracted.text.slice(0, 200)}`
      : "模型未返回有效图像数据"
  );
}

function shouldPreferChatImageEndpoint(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes("gpt-4o-image") ||
    lower.includes("gemini") ||
    lower.includes("midjourney") ||
    lower.includes("-chat")
  );
}

export function isLikelyImageOnlyModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return (
    lower.includes("dall-e") ||
    lower.includes("gpt-image") ||
    lower.includes("imagen") ||
    lower.includes("midjourney") ||
    lower.startsWith("mj") ||
    lower.includes("seedream") ||
    lower.includes("nano-banana") ||
    lower.includes("flux") ||
    lower.includes("ideogram") ||
    lower.includes("kolors") ||
    lower.includes("-image")
  );
}

async function generateViaImagesEndpoint(
  v1: string,
  provider: DecryptedAiProvider,
  modelId: string,
  builtPrompt: string,
  aspectRatio: string | null | undefined,
  references: DriverGenerateInput["references"],
  signal?: AbortSignal
): Promise<DriverGenerateResult> {
  const size = aspectRatioToOpenAiSize(aspectRatio, modelId);
  const lower = modelId.toLowerCase();
  const omitResponseFormatByDefault =
    lower.startsWith("gpt-image") ||
    lower.includes("nano-banana") ||
    lower.includes("seedream");

  // 1. Pure Text-to-Image -> /images/generations
  if (references.length === 0) {
    const sendGen = async (opts: {
      withResponseFormat: boolean;
      withSize: boolean;
    }) =>
      fetchAiResponse(`${v1}/images/generations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          prompt: builtPrompt,
          n: 1,
          ...(opts.withSize ? { size } : {}),
          ...(opts.withResponseFormat ? { response_format: "b64_json" } : {}),
        }),
        ...(signal ? { signal } : {}),
      });

    let withResponseFormat = !omitResponseFormatByDefault;
    let withSize = true;
    let res = await sendGen({ withResponseFormat, withSize });

    if (!res.ok && res.status === 400) {
      const errText = await readErrorMessage(res);
      const lowErr = errText.toLowerCase();
      if (withResponseFormat && lowErr.includes("response_format")) {
        withResponseFormat = false;
        res = await sendGen({ withResponseFormat, withSize });
      } else if (withSize && (lowErr.includes("size") || lowErr.includes("aspect"))) {
        withSize = false;
        res = await sendGen({ withResponseFormat, withSize });
      } else {
        throw new UpstreamHttpError(400, `生图失败 (400): ${errText}`);
      }
    }

    if (!res.ok) {
      const msg = await readErrorMessage(res);
      throw new UpstreamHttpError(
        res.status,
        `生图接口调用失败 (${res.status}): ${msg}`
      );
    }

    return parseImagesEndpointResponse(res, {
      endpoint: "/images/generations",
      modelId,
      emptyMessage: "OpenAI 兼容接口未返回图像结果",
      signal,
    });
  }

  // 2. Reference / Edit -> multipart /images/edits
  const buildFormData = (withSize: boolean) => {
    const fd = new FormData();
    fd.append("model", modelId);
    fd.append("prompt", builtPrompt);
    fd.append("n", "1");
    if (withSize) fd.append("size", size);

    if (references.length === 1) {
      const ref = references[0];
      const ext = ref.mimeType.includes("png")
        ? "png"
        : ref.mimeType.includes("webp")
          ? "webp"
          : "jpg";
      fd.append(
        "image",
        new Blob([new Uint8Array(ref.buffer)], { type: ref.mimeType }),
        `ref-1.${ext}`
      );
    } else {
      references.forEach((ref, idx) => {
        const ext = ref.mimeType.includes("png")
          ? "png"
          : ref.mimeType.includes("webp")
            ? "webp"
            : "jpg";
        fd.append(
          "image[]",
          new Blob([new Uint8Array(ref.buffer)], { type: ref.mimeType }),
          `ref-${idx + 1}.${ext}`
        );
      });
    }
    return fd;
  };

  let editRes = await fetchAiResponse(`${v1}/images/edits`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: buildFormData(true),
    ...(signal ? { signal } : {}),
  });

  if (!editRes.ok && editRes.status === 400) {
    const firstMsg = await readErrorMessage(editRes);
    const lowMsg = firstMsg.toLowerCase();
    if (lowMsg.includes("size") || lowMsg.includes("aspect")) {
      editRes = await fetchAiResponse(`${v1}/images/edits`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: buildFormData(false),
        ...(signal ? { signal } : {}),
      });
    } else {
      throw new UpstreamHttpError(
        400,
        `图像编辑/融合失败 (400): ${firstMsg}`
      );
    }
  }

  if (!editRes.ok) {
    const msg = await readErrorMessage(editRes);
    throw new UpstreamHttpError(
      editRes.status,
      `图像编辑/融合失败 (${editRes.status}): ${msg}`
    );
  }

  return parseImagesEndpointResponse(editRes, {
    endpoint: "/images/edits",
    modelId,
    emptyMessage: "图像编辑接口未返回结果",
    signal,
  });
}

async function generateWithImageModelProfile(
  v1: string,
  provider: DecryptedAiProvider,
  input: DriverGenerateInput,
  builtPrompt: string,
  configured: NonNullable<DriverGenerateInput["configuredImage"]>
): Promise<DriverGenerateResult> {
  const { settings, profile } = configured;
  const edit = input.references.length > 0 && profile.referenceMode === "edit";
  const operation: "generate" | "edit" = edit ? "edit" : "generate";
  const headers = new Headers({ Authorization: `Bearer ${provider.apiKey}` });
  const requestedN = Math.min(profile.maxN ?? 1, Math.max(1, input.n ?? settings.n ?? profile.defaultN ?? 1));

  // Filter & apply configured extraParams (respecting operation and dependsOn)
  const resolvedExtra: Record<string, string | number | boolean> = {};
  const rawExtra = input.extraParams ?? settings.extraParams ?? {};
  for (const param of profile.extraParams ?? []) {
    if (param.operations && !param.operations.includes(operation)) continue;
    const rawVal = Object.hasOwn(rawExtra, param.key) ? rawExtra[param.key] : param.defaultValue;
    if (rawVal === undefined || rawVal === "") continue;
    resolvedExtra[param.key] = rawVal;
  }
  const filteredExtra: Record<string, string | number | boolean> = {};
  for (const param of profile.extraParams ?? []) {
    if (!Object.hasOwn(resolvedExtra, param.key)) continue;
    if (param.dependsOn) {
      const depVal = resolvedExtra[param.dependsOn.key];
      if (depVal !== param.dependsOn.equals) continue;
    }
    filteredExtra[param.key] = resolvedExtra[param.key];
  }

  const fields: Record<string, unknown> = {
    model: input.modelId,
    prompt: builtPrompt,
    n: requestedN,
    size: settings.size,
    ...(settings.quality ? { quality: settings.quality } : {}),
    ...(profile.sendResolutionAndRatio ? {
      resolution: settings.resolution,
      aspect_ratio: input.aspectRatio,
    } : {}),
    ...(profile.negativePromptField && input.negativePrompt?.trim()
      ? { [profile.negativePromptField]: input.negativePrompt.trim() }
      : {}),
    ...filteredExtra,
  };

  let body: FormData | string;
  if (edit) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) {
      if (value != null) form.append(key, String(value));
    }
    input.references.forEach((ref, index) => {
      const extension = ref.mimeType.split("/")[1] || "jpg";
      form.append(
        "image",
        new Blob([new Uint8Array(ref.buffer)], { type: ref.mimeType }),
        `ref-${index + 1}.${extension}`
      );
    });
    body = form;
  } else {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify({
      ...fields,
      ...(input.references.length > 0 ? {
        image: input.references.map((ref) => `data:${ref.mimeType};base64,${ref.buffer.toString("base64")}`),
      } : {}),
    });
  }

  const endpoint = `/images/${edit ? "edits" : "generations"}`;
  const res = await fetchAiResponse(`${v1}${endpoint}`, {
    method: "POST",
    headers,
    body,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  if (!res.ok) {
    throw new UpstreamHttpError(
      res.status, `OpenAI 兼容接口调用失败 (${res.status}): ${await readErrorMessage(res)}`
    );
  }
  return parseImagesEndpointResponse(res, {
    endpoint,
    modelId: input.modelId,
    emptyMessage: edit ? "图像编辑接口未返回结果" : "OpenAI 兼容接口未返回图像结果",
    signal: input.signal,
  });
}

const NON_FALLBACK_STATUSES = new Set([401, 403, 429]);

export async function generateWithOpenAi(
  provider: DecryptedAiProvider,
  input: DriverGenerateInput
): Promise<DriverGenerateResult> {
  const v1 = normalizeOpenAiBaseUrl(provider.baseUrl);
  const modelId = input.modelId.trim();
  const omitNegFromPrompt = Boolean(input.configuredImage?.profile.negativePromptField);
  const builtPrompt = buildGenerationPrompt({
    mode: input.mode,
    userPrompt: input.prompt,
    negativePrompt: omitNegFromPrompt ? undefined : input.negativePrompt,
    aspectRatio: input.aspectRatio,
    references: input.references,
  });

  if (input.configuredImage) {
    return generateWithImageModelProfile(v1, provider, input, builtPrompt, input.configuredImage);
  }

  const preferChat = shouldPreferChatImageEndpoint(modelId);

  if (preferChat) {
    try {
      return await generateViaChatCompletions(
        v1,
        provider,
        modelId,
        builtPrompt,
        input.references,
        input.signal
      );
    } catch (chatErr) {
      if (
        chatErr instanceof UpstreamHttpError &&
        NON_FALLBACK_STATUSES.has(chatErr.status)
      ) {
        throw chatErr;
      }
      try {
        return await generateViaImagesEndpoint(
          v1,
          provider,
          modelId,
          builtPrompt,
          input.aspectRatio,
          input.references,
          input.signal
        );
      } catch {
        throw chatErr;
      }
    }
  }

  try {
    return await generateViaImagesEndpoint(
      v1,
      provider,
      modelId,
      builtPrompt,
      input.aspectRatio,
      input.references,
      input.signal
    );
  } catch (imgErr) {
    if (
      imgErr instanceof UpstreamHttpError &&
      NON_FALLBACK_STATUSES.has(imgErr.status)
    ) {
      throw imgErr;
    }
    try {
      return await generateViaChatCompletions(
        v1,
        provider,
        modelId,
        builtPrompt,
        input.references,
        input.signal
      );
    } catch (chatErr) {
      const primaryMsg = imgErr instanceof Error ? imgErr.message : String(imgErr);
      const statusHint =
        (imgErr instanceof UpstreamHttpError &&
          (imgErr.status === 503 || imgErr.status === 404)) ||
        (chatErr instanceof UpstreamHttpError &&
          (chatErr.status === 503 || chatErr.status === 404))
          ? "（请确认当前所选模型 ID 在您的渠道中真实可用，可在渠道编辑弹窗中「自动拉取可用模型」重新勾选）"
          : "";
      throw new Error(`${primaryMsg}${statusHint}`);
    }
  }
}

function resolveOpenAiAssistModel(
  provider: DecryptedAiProvider,
  requestedModel: string
): string {
  if (requestedModel && !isLikelyImageOnlyModel(requestedModel)) {
    return requestedModel;
  }
  const chatCandidate = provider.models.find((m) => !isLikelyImageOnlyModel(m));
  if (chatCandidate) {
    return chatCandidate;
  }
  throw new Error(
    `当前渠道「${provider.name}」仅配置了生图专用模型（${provider.models.slice(0, 3).join(", ")}），不支持提示词润色或反推。请在渠道中添加一个对话/视觉模型（如 gpt-4o-mini / gemini-2.5-flash）或再添加一个对话渠道。`
  );
}

export async function assistWithOpenAi(
  provider: DecryptedAiProvider,
  input: DriverAssistInput
): Promise<DriverAssistResult> {
  const v1 = normalizeOpenAiBaseUrl(provider.baseUrl);
  const modelId = resolveOpenAiAssistModel(provider, input.modelId);
  const { system, user } = buildAssistPrompts(input);

  const userContent: string | Array<Record<string, unknown>> = input.image
    ? [
        { type: "text", text: user },
        {
          type: "image_url",
          image_url: {
            url: `data:${input.image.mimeType};base64,${input.image.buffer.toString("base64")}`,
          },
        },
      ]
    : user;

  const sendChat = async (useJsonFormat: boolean) =>
    fetchAiResponse(`${v1}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        temperature: 0.4,
        ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });

  let res = await sendChat(true);
  if (!res.ok && res.status === 400) {
    res = await sendChat(false);
  }
  if (!res.ok) {
    const msg = await readErrorMessage(res);
    throw new Error(`OpenAI AI 助手调用失败 (${res.status}): ${msg}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const raw = extractTextFromMessageContent(data.choices?.[0]?.message?.content);
  return parseAssistResultPayload(raw, input, modelId);
}

export async function assistWithOpenAiStream(
  provider: DecryptedAiProvider,
  input: DriverAssistInput & {
    signal?: AbortSignal;
    onDelta: (chunk: string) => void;
  }
): Promise<DriverAssistResult> {
  const v1 = normalizeOpenAiBaseUrl(provider.baseUrl);
  const modelId = resolveOpenAiAssistModel(provider, input.modelId);
  const { system, user } = buildAssistPrompts(input);

  const userContent: string | Array<Record<string, unknown>> = input.image
    ? [
        { type: "text", text: user },
        {
          type: "image_url",
          image_url: {
            url: `data:${input.image.mimeType};base64,${input.image.buffer.toString("base64")}`,
          },
        },
      ]
    : user;

  const sendStream = async (useJsonFormat: boolean, signal: AbortSignal) =>
    fetchAiResponse(`${v1}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        temperature: 0.4,
        stream: true,
        ...(useJsonFormat ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: userContent },
        ],
      }),
      signal,
    });

  const { signal, cleanup } = createLinkedTimeoutSignal(input.signal, 90_000);
  try {
    let res = await sendStream(true, signal);
    if (!res.ok && res.status === 400) {
      res = await sendStream(false, signal);
    }
    if (!res.ok) {
      const msg = await readErrorMessage(res);
      throw new Error(`OpenAI AI 助手调用失败 (${res.status}): ${msg}`);
    }

    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    if (!res.body || contentType.includes("application/json")) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const raw = extractTextFromMessageContent(
        data.choices?.[0]?.message?.content
      );
      if (raw) input.onDelta(raw);
      return parseAssistResultPayload(raw, input, modelId);
    }

    let rawText = "";
    await consumeSseDataStream(res.body, (payload) => {
      try {
        const chunk = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: unknown } }>;
        };
        const delta = extractTextFromMessageContent(
          chunk.choices?.[0]?.delta?.content
        );
        if (delta) {
          rawText += delta;
          input.onDelta(delta);
        }
      } catch {
        // ignore partial non-JSON SSE keepalives
      }
    });

    return parseAssistResultPayload(rawText, input, modelId);
  } finally {
    cleanup();
  }
}
