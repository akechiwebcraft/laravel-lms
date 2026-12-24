import { NextResponse } from 'next/server';
import { generateLessonContentSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: ask for a suggested reading for one lesson (E12.3).
 *
 * A thin token-carrier over `POST /ai/generate/lesson-content`. Everything that matters
 * happens on the API: `ai.generate.content` is enforced there, the spend is metered against
 * the tenant's budget, and the result is a **draft** — nothing is written to any lesson.
 * The suggestion lands in the author's editor as unsaved text; saving it is the ordinary
 * `PUT /lessons/:id/content` under `course.lesson.update`.
 *
 * The API's own 503 states (no provider configured, budget exhausted) pass through unchanged:
 * "AI is not available right now" is the honest answer, and the author writes the lesson.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = generateLessonContentSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Give the lesson a title of at least a few words');
  }

  try {
    return NextResponse.json(await apiClient.generateLessonContent(session.accessToken, dto));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'The suggestion service is unavailable' }, { status: 502 });
  }
}
