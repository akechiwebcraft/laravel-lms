import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiError } from '../api-client';
import { apiProblem, unavailableProblem, zodProblem } from '../problem-response';

/**
 * The BFF's own errors, which have to be indistinguishable from the API's.
 *
 * A form cannot tell whether the BFF or the API refused it, and should not have to: it is the same
 * Zod contract in both places, so it must be the same response shape. Before this, the ~40
 * hand-written routes all answered `{ error: string }` — a shape `readProblem` understands but
 * that can never carry a field, which is why `/api/courses` validated with `createCourseSchema`
 * and then told the author "Please check the course details and try again."
 */
const schema = z.object({ title: z.string().min(3), priceMinor: z.number().int().min(0) });

async function body(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

describe('zodProblem', () => {
  it('names every field the parse rejected', async () => {
    const parsed = schema.safeParse({ title: 'ab', priceMinor: -5 });
    const res = zodProblem(parsed.success ? null : parsed.error, 'Check the course details.');

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');

    const problem = await body(res);
    expect(problem.title).toBe('Check the course details.');
    expect(problem.code).toBe('VALIDATION_FAILED');
    expect(problem.errors).toEqual([
      { field: 'title', message: expect.any(String) },
      { field: 'priceMinor', message: expect.any(String) },
    ]);
  });

  it('uses the same (root) sentinel as the API for a cross-field rule', async () => {
    const refined = z.object({ a: z.number(), b: z.number() }).refine((v) => v.b > v.a, 'b must exceed a');
    const parsed = refined.safeParse({ a: 2, b: 1 });

    const problem = await body(zodProblem(parsed.success ? null : parsed.error, 'Check it.'));

    expect(problem.errors).toEqual([{ field: '(root)', message: 'b must exceed a' }]);
  });

  it('still answers when the thrown thing is not a ZodError', async () => {
    // The same catch also sees a malformed JSON body. It has no fields, and must not crash the
    // route trying to read `issues` off a SyntaxError.
    const res = zodProblem(new SyntaxError('Unexpected token'), 'Invalid request body');

    expect(res.status).toBe(400);
    const problem = await body(res);
    expect(problem.title).toBe('Invalid request body');
    expect(problem.errors).toBeUndefined();
  });
});

describe('apiProblem', () => {
  it('forwards the API status, sentence and fields', async () => {
    const res = apiProblem(
      new ApiError(422, 'Validation failed', [{ field: 'slug', message: 'Already taken' }]),
    );

    expect(res.status).toBe(422);
    const problem = await body(res);
    expect(problem.title).toBe('Validation failed');
    expect(problem.errors).toEqual([{ field: 'slug', message: 'Already taken' }]);
  });

  it('omits errors entirely when the failure belongs to no field', async () => {
    // A 401 or a 502 with an empty `errors: []` would make a form render an empty error region.
    const problem = await body(apiProblem(new ApiError(401, 'Not signed in')));

    expect(problem.errors).toBeUndefined();
    expect(problem.title).toBe('Not signed in');
  });
});

describe('unavailableProblem', () => {
  it('answers 502 with no fields', async () => {
    const res = unavailableProblem('Could not create the course');
    expect(res.status).toBe(502);
    expect((await body(res)).errors).toBeUndefined();
  });
});
