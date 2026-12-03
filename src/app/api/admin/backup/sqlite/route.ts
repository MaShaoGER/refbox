import { NextResponse } from "next/server";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { createSqliteSnapshotBuffer, formatBackupTimestamp } from "@/lib/backup";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const buffer = createSqliteSnapshotBuffer();
    const filename = `refbox-backup-${formatBackupTimestamp()}.sqlite`;

    logAudit({
      actorId: auth.user.id,
      action: "admin.backup_sqlite",
      detail: { bytes: buffer.byteLength, filename },
      ipAddress: getClientIp(request),
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.sqlite3",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
