"use client";

import type { ApiErrorResponse } from "@/types/api";

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type ApiInit = Omit<RequestInit, "body"> & {
  body?: unknown;
  json?: unknown;
};

/**
 * Thin fetch wrapper: sends JSON (or FormData) with cookies,
 * parses JSON responses and throws ApiError with server message on failure.
 */
export async function api<T>(url: string, init: ApiInit = {}): Promise<T> {
  const { json, body, headers, ...rest } = init;
  const finalHeaders = new Headers(headers as HeadersInit | undefined);
  let finalBody: BodyInit | undefined;

  if (json !== undefined) {
    finalHeaders.set("Content-Type", "application/json");
    finalBody = JSON.stringify(json);
  } else if (body !== undefined) {
    finalBody = body as BodyInit;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      ...rest,
      headers: finalHeaders,
      body: finalBody,
    });
  } catch {
    throw new ApiError("网络连接失败，请稍后再试", 0, "NETWORK_ERROR");
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const err = (data || {}) as Partial<ApiErrorResponse>;
    throw new ApiError(
      err.error || `请求失败 (${res.status})`,
      res.status,
      err.code,
      err.details
    );
  }

  return data as T;
}

export function errorMessage(err: unknown, fallback = "操作失败，请稍后再试") {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
