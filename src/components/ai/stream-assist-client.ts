import type {
  AiAssistRequest,
  AiAssistResponse,
  AiAssistStreamEvent,
} from "@/types/api";

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("读取图片失败"));
      }
    };
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export async function dataUrlToFile(
  dataUrl: string,
  filename = "extracted-subject.png"
): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const ext = blob.type.split("/")[1] || "png";
  const safeName = filename.includes(".") ? filename : `${filename}.${ext}`;
  return new File([blob], safeName, { type: blob.type || "image/png" });
}

export async function streamAiAssist(
  request: AiAssistRequest,
  options: {
    signal?: AbortSignal;
    onEvent: (event: AiAssistStreamEvent) => void;
  }
): Promise<AiAssistResponse | null> {
  const res = await fetch("/api/ai/assist/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    signal: options.signal,
  });

  if (!res.ok) {
    let message = `AI 辅助请求失败 (${res.status})`;
    try {
      const json = (await res.json()) as {
        error?: { message?: string };
        message?: string;
      };
      message = json.error?.message || json.message || message;
    } catch {
      const text = await res.text().catch(() => "");
      if (text) message = text.slice(0, 240);
    }
    throw new Error(message);
  }

  if (!res.body) {
    throw new Error("服务端未返回流式响应");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: AiAssistResponse | null = null;

  const processLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, "");
    if (!line.startsWith("data:")) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    const event = JSON.parse(payload) as AiAssistStreamEvent;
    options.onEvent(event);
    if (event.type === "error") {
      throw new Error(event.message || "AI 辅助调用失败");
    }
    if (event.type === "result") {
      finalResult = event.data;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        processLine(line);
        newlineIdx = buffer.indexOf("\n");
      }
    }
    const tail = (buffer + decoder.decode()).trim();
    if (tail) {
      for (const line of tail.split("\n")) {
        processLine(line);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return finalResult;
}
