import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleAiRouteError, selectCandidateSchema } from "@/lib/ai/route-schemas";
import {
  deleteUserGenerationJob,
  getUserGenerationJob,
  selectGenerationJobCandidate,
} from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const res = getUserGenerationJob(auth.user, id);

    return NextResponse.json(res);
  } catch (err) {
    return handleAiRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const body = await request.json();
    const parsed = selectCandidateSchema.parse(body);
    const res = selectGenerationJobCandidate(auth.user, id, parsed.candidateIndex);

    return NextResponse.json(res);
  } catch (err) {
    return handleAiRouteError(err);
  }
}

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
