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

export function handleRouteError(err: unknown): NextResponse {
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
