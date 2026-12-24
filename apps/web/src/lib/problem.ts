/**
 * Reading RFC 7807 problem+json responses from the API.
 *
 * The API's ProblemFilter puts the human-readable message in `title` and uses `detail` only
 * as an optional elaboration (see apps/api/src/common/filters/problem.filter.ts): a
 * `NotFoundException('No active member…')` becomes `{ title: 'No active member…' }` with no
 * `detail` at all. Client code that reads only `detail` therefore shows its generic fallback
 * for every real API error — which is exactly what happened before this helper existed.
 *
 * Prefer `detail` (more specific when present), fall back to `title`, then to '' so callers
 * can decide on their own default copy.
 */
export interface ProblemJson {
  title?: string;
  detail?: string;
  status?: number;
  code?: string;
  /**
   * Per-field detail. The API has emitted this since Phase 1 — `ProblemFilter` maps every
   * `ZodError` issue to `{ field: issue.path.join('.'), message }`, and a Prisma P2002 to the
   * columns of the unique index with "Already taken". The BFF proxies are pipes and forward the
   * body untouched, so it arrives in the browser intact. It was simply never read.
   */
  errors?: Array<{ field?: string; message?: string }>;
}

/** Extract the best human-readable message from a failed API/BFF response. */
export async function problemMessage(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as ProblemJson | { error?: string } | null;
  return pick(body);
}

/**
 * The message *and* the fields it belongs to, from one read of the body.
 *
 * A `Response` body can only be consumed once, so this cannot be `problemMessage` plus a second
 * helper — it has to be one call, which is why it returns both halves rather than composing.
 *
 * The API uses two sentinel field names for issues that belong to no single input: `(root)` for a
 * whole-object refinement ("end date must be after start date") and `(request)` for a malformed
 * request. Those are folded into the banner message instead of being attached to a field nobody
 * can see, because an error a form cannot point at must still be shown somewhere.
 */
export async function readProblem(res: Response): Promise<{
  message: string;
  fields: Record<string, string>;
}> {
  const body = (await res.json().catch(() => null)) as ProblemJson | { error?: string } | null;
  const message = pick(body);
  const fields: Record<string, string> = {};
  const orphaned: string[] = [];

  const errors = body && 'errors' in body && Array.isArray(body.errors) ? body.errors : [];
  for (const issue of errors) {
    const message = typeof issue?.message === 'string' ? issue.message : '';
    const field = typeof issue?.field === 'string' ? issue.field : '';
    if (!message) continue;
    if (!field || field === '(root)' || field === '(request)') {
      orphaned.push(message);
      continue;
    }
    // First wins. Zod can report two issues for one field (too short *and* wrong format); the
    // first is the one it hit first, and stacking both under one input reads as noise.
    if (!(field in fields)) fields[field] = message;
  }

  return {
    message: orphaned.length > 0 ? [message, ...orphaned].filter(Boolean).join(' ') : message,
    fields,
  };
}

/**
 * The same extraction, from a raw body string.
 *
 * `XMLHttpRequest` hands back `responseText`, not a `Response`, so the upload path in
 * `components/attachments.tsx` cannot use `problemMessage`. It shares this function rather than
 * re-implementing the precedence, because the `detail`-then-`title` order is the subtle part —
 * getting it backwards is what silently swallowed every API error message before this file
 * existed, and one copy of that rule is one place for it to be wrong.
 *
 * Returns null (rather than '') when there is no usable message, so a caller can tell "the
 * server said nothing" apart from "the server said the empty string" and pick its own fallback.
 */
export function problemFromText(text: string): string | null {
  if (!text) return null;
  try {
    return pick(JSON.parse(text) as ProblemJson | { error?: string } | null) || null;
  } catch {
    return null;
  }
}

function pick(body: ProblemJson | { error?: string } | null): string {
  if (!body) return '';
  if ('detail' in body && body.detail) return body.detail;
  if ('title' in body && body.title) return body.title;
  // The BFF's own guard responses use a plain { error } shape.
  if ('error' in body && body.error) return body.error;
  return '';
}
