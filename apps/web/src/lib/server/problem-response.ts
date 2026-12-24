import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import type { ApiError } from './api-client';

/**
 * The BFF's own error responses, in the same shape the API uses.
 *
 * Two kinds of BFF route exist here and only one of them is a pipe. The `[...path]` proxies
 * forward the API's body untouched, so RFC 7807 and its `errors: [{field, message}]` array arrive
 * in the browser intact. The ~40 hand-written routes — the ones that must turn tokens into a
 * cookie, or validate before spending a round trip — build their own response, and every one of
 * them flattened the failure to `{ error: string }`.
 *
 * That mattered more than it looks. `/api/courses` validates the posted body with
 * `createCourseSchema` *before* calling the API, which is right: a two-character title should not
 * cost a network hop. But the catch was `catch {` with no binding, so a `ZodError` that knew
 * exactly which field was wrong was discarded in favour of "Please check the course details and
 * try again." The form was left to say the same thing the user could already see.
 *
 * Emitting the API's shape means the client has one reader (`readProblem`) rather than one per
 * origin, and a form cannot tell whether the BFF or the API refused it — which is correct, because
 * it is the same contract in both places.
 */

interface ProblemBody {
  title: string;
  status: number;
  code: string;
  errors?: Array<{ field: string; message: string }>;
}

function json(body: ProblemBody): NextResponse {
  return NextResponse.json(body, {
    status: body.status,
    headers: { 'content-type': 'application/problem+json' },
  });
}

/**
 * A local validation failure, with the field detail Zod already worked out.
 *
 * `error` is `unknown` because the same catch also sees a malformed JSON body, which is not a
 * `ZodError` and has no fields — that case still gets the sentence, just nothing to attach it to.
 */
export function zodProblem(error: unknown, title: string, status = 400): NextResponse {
  if (!(error instanceof ZodError)) return json({ title, status, code: 'BAD_REQUEST' });

  return json({
    title,
    status,
    code: 'VALIDATION_FAILED',
    // Same mapping as the API's ProblemFilter, including the `(root)` sentinel for a refinement
    // that belongs to no single field — the client folds that one into the banner.
    errors: error.issues.map((issue) => ({
      field: issue.path.join('.') || '(root)',
      message: issue.message,
    })),
  });
}

/** An error the API returned, forwarded with its status, its sentence and its fields. */
export function apiProblem(err: ApiError): NextResponse {
  return json({
    title: err.message,
    status: err.status,
    code: err.status === 422 ? 'VALIDATION_FAILED' : 'ERROR',
    errors: err.fields.length > 0 ? err.fields : undefined,
  });
}

/** The API could not be reached at all. Belongs to no field by definition. */
export function unavailableProblem(title: string, status = 502): NextResponse {
  return json({ title, status, code: 'DEPENDENCY_UNAVAILABLE' });
}
