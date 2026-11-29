import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleAiRouteError } from "@/lib/ai/route-schemas";
import { deleteUserGenerationJob } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    deleteUserGenerationJob(auth.user, id);

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
