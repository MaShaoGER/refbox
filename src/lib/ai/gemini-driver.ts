import { fetchAiResponse, parseAiProviderUrl } from "./outbound";
import {
  buildAssistPrompts,
  buildGenerationPrompt,
  consumeSseDataStream,
  createLinkedTimeoutSignal,
  parseAssistResultPayload,
} from "./prompt-builder";
import {
  DEFAULT_GEMINI_BASE_URL,
  type DecryptedAiProvider,
  type DriverAssistInput,
  type DriverAssistResult,
  type DriverGenerateInput,
  type DriverGenerateResult,
  type DriverProviderTestResult,
} from "./types";

const GEMINI_ASPECT_RATIOS = new Set([
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
]);

const IMAGEN_ASPECT_RATIOS = new Set(["1:1", "3:4", "4:3", "9:16", "16:9"]);

export function normalizeGeminiRootUrl(baseUrl?: string | null): string {
  const raw = (baseUrl || "").trim() || DEFAULT_GEMINI_BASE_URL;
  const url = parseAiProviderUrl(raw);
  return url.href
    .replace(/\/+$/, "")
    .replace(/\/v1beta$/i, "")
    .replace(/\/v1$/i, "");
}

async function readErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  if (!text) return `HTTP ${res.status} ${res.statusText}`;
  try {
    const json = JSON.parse(text) as { error?: { message?: string }; message?: string };
    const msg = json?.error?.message || json?.message;
    if (msg) return msg;
  } catch {
    // ignore
  }
  return text.slice(0, 300);
}

export async function testGeminiConnection(params: {
  baseUrl?: string | null;
  apiKey: string;
}): Promise<DriverProviderTestResult> {
  const start = Date.now();
  try {
    const root = normalizeGeminiRootUrl(params.baseUrl);
    const res = await fetchAiResponse(`${root}/v1beta/models`, {
      method: "GET",
      headers: {
        "x-goog-api-key": params.apiKey,
      },
      signal: AbortSignal.timeout(15_000),
    });

    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const msg = await readErrorMessage(res);
      return {
        ok: false,
        message: `Gemini 接口返回错误 (${res.status}): ${msg}`,
        latencyMs,
      };
    }

    const data = (await res.json()) as {
      models?: Array<{ name?: string }>;
    };
    const models = Array.from(
      new Set(
        (data.models ?? [])
          .map((m) => (m.name || "").replace(/^models\//, "").trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b));

    return {
      ok: true,
      message: `连接成功，已发现 ${models.length} 个可用模型`,
      latencyMs,
      detectedModels: models.slice(0, 500),
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "连接 Gemini 接口失败",
      latencyMs: Date.now() - start,
    };
  }
}

export async function generateWithGemini(
  provider: DecryptedAiProvider,
  input: DriverGenerateInput
): Promise<DriverGenerateResult> {
  const root = normalizeGeminiRootUrl(provider.baseUrl);
  const modelId = input.modelId.trim();
  const builtPrompt = buildGenerationPrompt({
    mode: input.mode,
    userPrompt: input.prompt,
    negativePrompt: input.negativePrompt,
    aspectRatio: input.aspectRatio,
    references: input.references,
  });

  // Imagen :predict endpoint (text-to-image only)
  if (modelId.toLowerCase().startsWith("imagen-")) {
    if (input.references.length > 0) {
      throw new Error(
        `当前选择的模型 ${modelId} 为 Imagen 文生图模型，不支持多图参考或改图。请切换为 Gemini 多模态生图模型（如 gemini-2.5-flash-image）。`
      );
    }
    const parameters: Record<string, unknown> = { sampleCount: 1 };
    if (input.aspectRatio && IMAGEN_ASPECT_RATIOS.has(input.aspectRatio)) {
      parameters.aspectRatio = input.aspectRatio;
    }

    const res = await fetchAiResponse(
      `${root}/v1beta/models/${encodeURIComponent(modelId)}:predict`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": provider.apiKey,
        },
        body: JSON.stringify({
          instances: [{ prompt: builtPrompt }],
          parameters,
        }),
        ...(input.signal ? { signal: input.signal } : {}),
      }
    );

    if (!res.ok) {
      const msg = await readErrorMessage(res);
      throw new Error(`Imagen 生成失败 (${res.status}): ${msg}`);
    }

    const payload = (await res.json()) as {
      predictions?: Array<{
        bytesBase64Encoded?: string;
        mimeType?: string;
      }>;
    };
    const pred = payload.predictions?.[0];
    if (!pred?.bytesBase64Encoded) {
      console.warn("[RefBox AI] Empty Gemini image response", {
        endpoint: ":predict",
        modelId,
        predictionCount: payload.predictions?.length ?? 0,
      });
      throw new Error("Imagen 未返回图片数据");
    }
    return {
      imageBuffer: Buffer.from(pred.bytesBase64Encoded, "base64"),
      mimeType: pred.mimeType || "image/png",
    };
  }

  // Gemini native multimodal generateContent
  const parts: Array<Record<string, unknown>> = [];
  input.references.forEach((ref, idx) => {
    const label = (ref.roleLabel || ref.slot || `REF_${idx + 1}`).toUpperCase();
    parts.push({ text: `[Reference Image ${idx + 1} - ${label}]` });
    parts.push({
      inlineData: {
        mimeType: ref.mimeType,
        data: ref.buffer.toString("base64"),
      },
    });
  });
  parts.push({ text: builtPrompt });

  const aspect =
    input.aspectRatio && GEMINI_ASPECT_RATIOS.has(input.aspectRatio)
      ? input.aspectRatio
      : undefined;

  const sendGenerate = async (includeImageConfig: boolean) => {
    const generationConfig: Record<string, unknown> = {
      responseModalities: ["TEXT", "IMAGE"],
    };
    if (includeImageConfig && aspect) {
      generationConfig.imageConfig = { aspectRatio: aspect };
    }
    return fetchAiResponse(
      `${root}/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": provider.apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig,
        }),
        ...(input.signal ? { signal: input.signal } : {}),
      }
    );
  };

  let res = await sendGenerate(Boolean(aspect));
  if (!res.ok && res.status === 400 && aspect) {
    const firstErr = await readErrorMessage(res);
    if (
      firstErr.toLowerCase().includes("imageconfig") ||
      firstErr.toLowerCase().includes("aspectratio") ||
      firstErr.toLowerCase().includes("unknown name")
    ) {
      res = await sendGenerate(false);
    } else {
      throw new Error(`Gemini 生成失败 (400): ${firstErr}`);
    }
  }

  if (!res.ok) {
    const msg = await readErrorMessage(res);
    throw new Error(`Gemini 生成失败 (${res.status}): ${msg}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      finishReason?: string;
      content?: {
        parts?: Array<{
          text?: string;
          inlineData?: { mimeType?: string; data?: string };
          inline_data?: { mime_type?: string; data?: string };
        }>;
      };
    }>;
    promptFeedback?: { blockReason?: string };
  };

  if (data.promptFeedback?.blockReason) {
    console.warn("[RefBox AI] Empty Gemini image response", {
      endpoint: ":generateContent",
      modelId,
      blockReason: data.promptFeedback.blockReason,
    });
    throw new Error(`请求被安全策略拦截: ${data.promptFeedback.blockReason}`);
  }

  const candidate = data.candidates?.[0];
  const outParts = candidate?.content?.parts ?? [];
  let textNote = "";

  for (const part of outParts) {
    if (part.text) {
      textNote = [textNote, part.text].filter(Boolean).join("\n");
    }
    const b64 = part.inlineData?.data ?? part.inline_data?.data;
    const mime =
      part.inlineData?.mimeType ?? part.inline_data?.mime_type ?? "image/png";
    if (b64) {
      return {
        imageBuffer: Buffer.from(b64, "base64"),
        mimeType: mime,
        revisedPrompt: textNote || undefined,
      };
    }
  }

  const reason = candidate?.finishReason ? ` (${candidate.finishReason})` : "";
  console.warn("[RefBox AI] Empty Gemini image response", {
    endpoint: ":generateContent",
    modelId,
    finishReason: candidate?.finishReason ?? null,
    candidateCount: data.candidates?.length ?? 0,
    textPreview: textNote ? textNote.slice(0, 240) : null,
  });
  throw new Error(
    textNote
      ? `模型仅返回了文本而未输出图片${reason}: ${textNote.slice(0, 220)}`
      : `模型未返回有效图像${reason}，请确认所选模型支持图像输出`
  );
}

function resolveGeminiAssistModel(
  provider: DecryptedAiProvider,
  requestedModel: string
): string {
  const lower = requestedModel.toLowerCase();
  if (
    requestedModel &&
    !lower.startsWith("imagen-") &&
    !lower.includes("-image")
  ) {
    return requestedModel;
  }
  const textCandidate = provider.models.find((m) => {
    const l = m.toLowerCase();
    return !l.startsWith("imagen-") && !l.includes("-image");
  });
  return textCandidate || "gemini-2.5-flash";
}

export async function assistWithGemini(
  provider: DecryptedAiProvider,
  input: DriverAssistInput
): Promise<DriverAssistResult> {
  const root = normalizeGeminiRootUrl(provider.baseUrl);
  const modelId = resolveGeminiAssistModel(provider, input.modelId);
  const { system, user } = buildAssistPrompts(input);

  const parts: Array<Record<string, unknown>> = [];
  if (input.image) {
    parts.push({
      inlineData: {
        mimeType: input.image.mimeType,
        data: input.image.buffer.toString("base64"),
      },
    });
  }
  parts.push({ text: user });

  const sendAssist = async (useJsonMime: boolean) =>
    fetchAiResponse(
      `${root}/v1beta/models/${encodeURIComponent(modelId)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": provider.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.4,
            ...(useJsonMime ? { responseMimeType: "application/json" } : {}),
          },
        }),
        signal: AbortSignal.timeout(60_000),
      }
    );

  let res = await sendAssist(true);
  if (!res.ok && res.status === 400) {
    res = await sendAssist(false);
  }
  if (!res.ok) {
    const msg = await readErrorMessage(res);
    throw new Error(`Gemini AI 助手调用失败 (${res.status}): ${msg}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text || "")
    .join("\n")
    .trim();

  return parseAssistResultPayload(rawText, input, modelId);
}

export async function assistWithGeminiStream(
  provider: DecryptedAiProvider,
  input: DriverAssistInput & {
    signal?: AbortSignal;
    onDelta: (chunk: string) => void;
  }
): Promise<DriverAssistResult> {
  const root = normalizeGeminiRootUrl(provider.baseUrl);
  const modelId = resolveGeminiAssistModel(provider, input.modelId);
  const { system, user } = buildAssistPrompts(input);

  const parts: Array<Record<string, unknown>> = [];
  if (input.image) {
    parts.push({
      inlineData: {
        mimeType: input.image.mimeType,
        data: input.image.buffer.toString("base64"),
      },
    });
  }
  parts.push({ text: user });

  const sendStream = async (useJsonMime: boolean, signal: AbortSignal) =>
    fetchAiResponse(
      `${root}/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": provider.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.4,
            ...(useJsonMime ? { responseMimeType: "application/json" } : {}),
          },
        }),
        signal,
      }
    );

  const { signal, cleanup } = createLinkedTimeoutSignal(input.signal, 90_000);
  try {
    let res = await sendStream(true, signal);
    if (!res.ok && res.status === 400) {
      res = await sendStream(false, signal);
    }
    if (!res.ok) {
      const msg = await readErrorMessage(res);
      throw new Error(`Gemini AI 助手调用失败 (${res.status}): ${msg}`);
    }

    const contentType = res.headers.get("content-type")?.toLowerCase() ?? "";
    if (!res.body || contentType.includes("application/json")) {
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText = (data.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text || "")
        .join("\n")
        .trim();
      if (rawText) input.onDelta(rawText);
      return parseAssistResultPayload(rawText, input, modelId);
    }

    let rawText = "";
    await consumeSseDataStream(res.body, (payload) => {
      try {
        const chunk = JSON.parse(payload) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text = (chunk.candidates?.[0]?.content?.parts ?? [])
          .map((p) => p.text || "")
          .join("");
        if (text) {
          rawText += text;
          input.onDelta(text);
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
