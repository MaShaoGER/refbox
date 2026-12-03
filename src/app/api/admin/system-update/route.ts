import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { callUpdateService, updateSelection, updateSocket } from "@/lib/system-update";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

async function serviceResponse(socket: string, payload?: Parameters<typeof callUpdateService>[1]) {
  try {
    const { status, body } = await callUpdateService(socket, payload);
    return NextResponse.json(body, { status, headers: noStore });
  } catch {
    return NextResponse.json({ error: "无法连接 VPS 更新器。" }, { status: 503, headers: noStore });
  }
}

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const socket = updateSocket();
    if (socket) return serviceResponse(socket);
    return NextResponse.json({ enabled: false, current: null, candidate: null, notice: null, history: [] }, { headers: noStore });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    if (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin") {
      return NextResponse.json({ error: "请在 RefBox 管理后台操作。" }, { status: 403, headers: noStore });
    }
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      return NextResponse.json({ error: "请求格式无效。" }, { status: 415, headers: noStore });
    }
    const body = updateSelection.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: "更新版本无效，请刷新后重试。" }, { status: 400, headers: noStore });
    }
    const socket = updateSocket();
    if (!socket) {
      return NextResponse.json({ error: "此实例尚未接入 VPS 更新器。" }, { status: 503, headers: noStore });
    }
    return serviceResponse(socket, { ...body.data, actor: `${auth.user.displayName} (${auth.user.id})`.slice(0, 200) });
  } catch (error) {
    return handleRouteError(error);
  }
}
