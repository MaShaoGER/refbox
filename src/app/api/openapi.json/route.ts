import { NextResponse } from "next/server";
import { buildOpenApiSpec, resolvePublicOrigin } from "@/lib/openapi";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const origin = resolvePublicOrigin(request);
  const spec = buildOpenApiSpec(origin);
  return NextResponse.json(spec, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
