import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function jsonError(
  error: string,
  status = 400,
  code?: string,
  details?: unknown
): NextResponse {
  return NextResponse.json(
    { error, ...(code ? { code } : {}), ...(details ? { details } : {}) },
    { status }
  );
}

const operationLimits = { upload: 2, media: 8, thumbnail: 24, ai: 2, import: 1, pixabaySearch: 2 } as const;
type Operation = keyof typeof operationLimits;

declare global {
  var __refboxActiveOperations: Map<Operation, number> | undefined;
}

export class OperationLimitError extends Error {}

export function acquireOperationSlot(operation: Operation): () => void {
  const active = (globalThis.__refboxActiveOperations ??= new Map());
  const count = active.get(operation) ?? 0;
  if (count >= operationLimits[operation]) throw new OperationLimitError();
  active.set(operation, count + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active.set(operation, (active.get(operation) ?? 1) - 1);
  };
}

export async function withOperationLimit<T>(
  operation: Operation,
  run: () => Promise<T>
): Promise<T> {
  const release = acquireOperationSlot(operation);
  try {
    return await run();
  } finally {
    release();
  }
}

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof OperationLimitError) {
    const response = jsonError("请求过多，请稍后再试", 429, "TOO_MANY_REQUESTS");
    response.headers.set("Retry-After", "5");
    return response;
  }
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    return jsonError(
      firstIssue?.message || "请求参数校验失败",
      400,
      "VALIDATION_ERROR",
      err.issues
    );
  }
  if (err instanceof SyntaxError) {
    return jsonError("请求 JSON 格式错误", 400, "INVALID_JSON");
  }
  console.error("[RefBox API Error]", err);
  return jsonError("服务器内部错误", 500, "INTERNAL_ERROR");
}
