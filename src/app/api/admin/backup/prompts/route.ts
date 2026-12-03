import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { buildPromptsBackupPayload, formatBackupTimestamp } from "@/lib/backup";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const payload = buildPromptsBackupPayload(auth.user);
    const jsonText = JSON.stringify(payload, null, 2);
    const filename = `refbox-prompts-${formatBackupTimestamp()}.json`;

    logAudit({
      actorId: auth.user.id,
      action: "admin.export_prompts_json",
      detail: { count: payload.counts.prompts, filename },
      ipAddress: getClientIp(request),
    });

    return new NextResponse(jsonText, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
