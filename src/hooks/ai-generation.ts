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

type PollOptions = {
  signal?: AbortSignal;
  onStatus?: (res: GenerateImageResponse) => void;
  pollIntervalMs?: number;
};

export async function submitAndPollGenerationJob(
  payload: GenerateImageRequest,
  options?: PollOptions & {
    onQueued?: (res: GenerateImageResponse) => void;
  }
): Promise<GenerateImageResponse> {
  const initial = await api<GenerateImageResponse>("/api/ai/generate", {
    method: "POST",
    json: { ...payload, async: true },
    signal: options?.signal,
  });

  options?.onQueued?.(initial);
  return pollGenerationJob(initial, options);
}

export async function pollGenerationJob(
  initial: GenerateImageResponse,
  options?: PollOptions
): Promise<GenerateImageResponse> {
  const signal = options?.signal;
  const pollIntervalMs = Math.max(500, options?.pollIntervalMs ?? 1500);
  let current = initial;
  let consecutiveTransientErrors = 0;

  options?.onStatus?.(current);
  while (current.job.status !== "SUCCEEDED" && current.job.status !== "FAILED") {
    await waitWithSignal(pollIntervalMs, signal);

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
      if (!isTransient || consecutiveTransientErrors >= 5) throw err;
      consecutiveTransientErrors += 1;
      continue;
    }
    options?.onStatus?.(current);
  }
  if (current.job.status === "FAILED") {
    throw new ApiError(current.job.errorMessage || "生图任务失败", 502, "GENERATION_FAILED");
  }
  return current;
}
