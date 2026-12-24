import { NextResponse } from 'next/server';
import { generateCourseOutlineSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: ask for a suggested course outline (E12.2).
 *
 * A thin token-carrier over `POST /ai/generate/course-outline`. Everything that matters
 * happens on the API: `ai.generate.course` is enforced there, the spend is metered against
 * the tenant's budget, and the result is a **draft** — nothing is written to any course.
 * Applying a suggestion is a separate, explicitly permissioned call
 * (`/api/structure/courses/:id/structure/apply`).
 *
 * The API's own 503 states (no provider configured, budget exhausted) are passed through
 * unchanged rather than dressed up as an error: "AI is not available right now" is the
 * honest answer, and the caller degrades to hand-authoring.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = generateCourseOutlineSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Describe the course in at least a few words');
  }

  try {
    return NextResponse.json(await apiClient.generateCourseOutline(session.accessToken, dto));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'The suggestion service is unavailable' }, { status: 502 });
  }
}
