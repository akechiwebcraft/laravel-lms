'use client';

import { useCallback, useState } from 'react';
import type { ZodError } from 'zod';
import { readProblem } from './problem';

/**
 * A form's error state: one banner message, plus a message per field.
 *
 * Every dialog in the product had written the same four lines — `useState<string | null>`, catch,
 * `setError(await problemMessage(res))`, render a banner — and thrown away the part of the answer
 * that said *which field*. The API names it: `ProblemFilter` turns each `ZodError` issue into
 * `{ field, message }` and a duplicate-key violation into the offending columns. So "title must be
 * at least 3 characters" arrived, was flattened to "Validation failed", and the author was left to
 * work out which of nine inputs it meant.
 *
 * Reading it is what makes `<Field error>` do anything: the primitive has owned `aria-invalid` and
 * `aria-describedby` since it was written, and 57 of its 58 call sites passed no error, so WCAG
 * 3.3.1 was being failed by a component built specifically to satisfy it.
 *
 * ### Why the errors clear on submit and not on change
 *
 * These come from the server, so they describe the values the server last saw. Clearing them per
 * keystroke would need a client-side copy of the rule to decide when a field became valid — a
 * second source of truth for validation, which the contracts rule exists to prevent. Clearing all
 * of them when the form is resubmitted is honest: the next answer replaces the last one.
 */
export function useFormErrors() {
  const [message, setMessage] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  /** Read a failed response into this state. Returns the banner message for callers that throw. */
  const capture = useCallback(async (res: Response): Promise<string> => {
    const problem = await readProblem(res);
    setMessage(problem.message || null);
    setFields(problem.fields);
    return problem.message;
  }, []);

  /** Show a message that did not come from a response — a network failure, or a local guard. */
  const fail = useCallback((text: string) => {
    setMessage(text);
    setFields({});
  }, []);

  /**
   * A validation failure the form found itself, by parsing the same contract before submitting.
   *
   * Several forms do that — it is right, since a two-character title should not cost a round trip
   * — and then reported `issues[0].message` as a banner, discarding the other issues and the field
   * every one of them names. Routing it through the same state as a server failure means a form
   * shows one thing whichever side noticed, and the mapping matches `zodProblem` on the BFF.
   */
  const captureZod = useCallback((error: ZodError): void => {
    const next: Record<string, string> = {};
    for (const issue of error.issues) {
      const path = issue.path.join('.');
      if (path && !(path in next)) next[path] = issue.message;
    }
    setFields(next);
    setMessage(error.issues[0]?.message ?? null);
  }, []);

  const reset = useCallback(() => {
    setMessage(null);
    setFields({});
  }, []);

  /**
   * The message for one input, if the server named it.
   *
   * Nested paths arrive dotted (`sections.0.title`), so a caller with an array of rows asks for
   * the path it rendered rather than the leaf name.
   */
  const fieldError = useCallback((name: string): string | undefined => fields[name], [fields]);

  return {
    message,
    fieldError,
    capture,
    captureZod,
    fail,
    reset,
    hasFieldErrors: Object.keys(fields).length > 0,
  };
}
