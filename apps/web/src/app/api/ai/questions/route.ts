import { NextResponse } from 'next/server';
import { generateQuestionsSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: ask for a suggested set of bank questions (E12.4).
 *
 * A thin token-carrier over `POST /ai/generate/questions`. Everything that matters happens on
 * the API: `ai.generate.question` is enforced there, the spend is metered against the tenant's
 * budget, each question is validated against the very shape the bank accepts, and the result is
 * a **draft** — nothing is written to any bank. Adding one is the ordinary
 * `POST /question-banks/:id/questions` under `assess.question.create`.
 *
 * The API's 503 states (no provider, budget spent, nothing usable came back) pass through
 * unchanged: "AI is not available right now" is the honest answer, and the teacher writes the
 * questions themselves.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = generateQuestionsSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Describe the topic in at least a few words');
  }

  try {
    return NextResponse.json(await apiClient.generateQuestions(session.accessToken, dto));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'The suggestion service is unavailable' }, { status: 502 });
  }
}
