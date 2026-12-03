"use client";

import type { GenerateImageRequest, GenerateImageResponse } from "@/types/api";
import { ApiError, api } from "@/hooks/api";

function createAbortError(): Error {
  const err = new Error("生图请求已取消");
  err.name = "AbortError";
  return err;
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function submitAndPollGenerationJob(
  payload: GenerateImageRequest,
  options?: {
    signal?: AbortSignal;
    onQueued?: (res: GenerateImageResponse) => void;
    pollIntervalMs?: number;
  }
): Promise<GenerateImageResponse> {
  const signal = options?.signal;
  const pollIntervalMs = Math.max(500, options?.pollIntervalMs ?? 1500);

  const initial = await api<GenerateImageResponse>("/api/ai/generate", {
    method: "POST",
    json: { ...payload, async: true },
    signal,
  });

  options?.onQueued?.(initial);

  if (initial.job.status === "SUCCEEDED") {
    return initial;
  }
  if (initial.job.status === "FAILED") {
    throw new ApiError(
      initial.job.errorMessage || "生图任务失败",
      502,
      "GENERATION_FAILED"
    );
  }

  let consecutiveTransientErrors = 0;
  while (true) {
    await waitWithSignal(pollIntervalMs, signal);

    let current: GenerateImageResponse;
    try {
      current = await api<GenerateImageResponse>(
        `/api/ai/jobs/${encodeURIComponent(initial.job.id)}`,
        { signal }
      );
      consecutiveTransientErrors = 0;
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) {
        throw createAbortError();
      }
      const isTransient =
        err instanceof ApiError && (err.status === 0 || err.status >= 500);
      if (isTransient && consecutiveTransientErrors < 5) {
        consecutiveTransientErrors += 1;
        continue;
      }
      throw err;
    }

    if (current.job.status === "SUCCEEDED") {
      return current;
    }
    if (current.job.status === "FAILED") {
      throw new ApiError(
        current.job.errorMessage || "生图任务失败",
        502,
        "GENERATION_FAILED"
      );
    }
  }
}
