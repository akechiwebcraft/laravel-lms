import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readProblem } from '../problem';

/**
 * Forms must show the server's per-field answer, and must ask for fields that exist.
 *
 * The API has named the offending field on every validation failure since Phase 1:
 * `ProblemFilter` maps each `ZodError` issue to `{ field: issue.path.join('.'), message }`, and a
 * Prisma P2002 to the columns of the unique index with "Already taken". The BFF proxies forward
 * the body untouched. All of it arrived in the browser and none of it was read — `problemMessage`
 * took `title` and dropped `errors[]` on the floor.
 *
 * The visible consequence was `<Field>`: a component written specifically to satisfy WCAG 3.3.1,
 * owning `aria-invalid` and `aria-describedby` so no caller could forget them — used 58 times,
 * with **one** call site passing an error. A screen-reader user was told "Validation failed" and
 * left to find which of nine inputs it meant.
 *
 * ### The failure mode this guards
 *
 * `fieldError('titel')` renders nothing. Not an error, not a warning — the message is silently
 * dropped and the form looks like it did before. So every field path a form asks for is checked
 * against the keys the contracts actually define. A rename in `packages/contracts` breaks this
 * test rather than quietly un-wiring a form.
 */

const WEB = join(__dirname, '..', '..');
const CONTRACTS = join(WEB, '..', '..', '..', 'packages', 'contracts', 'src');

function walk(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path, ext);
    return path.endsWith(ext) ? [path] : [];
  });
}

/** Every key any Zod object in the contracts declares — the names an API error can carry. */
function contractFieldNames(): Set<string> {
  const names = new Set<string>();
  for (const file of walk(CONTRACTS, '.ts')) {
    const source = readFileSync(file, 'utf8');
    // `  fieldName: z.` / `  fieldName: someSchema` at the head of an object property.
    for (const match of source.matchAll(/^\s{2,}(\w+):\s*(?:z\.|\w+Schema\b|\w+WritableShape\b)/gm)) {
      if (match[1]) names.add(match[1]);
    }
  }
  return names;
}

const FIELD_NAMES = contractFieldNames();

const APP = join(WEB, 'app');
const screens = walk(APP, '.tsx').map((path) => ({
  path: path.slice(APP.length + 1).replace(/\\/g, '/'),
  source: readFileSync(path, 'utf8'),
}));

/**
 * Every field path a screen asks for, quoted or templated.
 *
 * `fieldError('title')` and fieldError(`options.${index}.text`) are the same question asked two
 * ways; an interpolated segment becomes the literal `${}` so the surrounding path — the part that
 * can be misspelled — stays checkable.
 */
function fieldErrorPaths(source: string): string[] {
  const paths: string[] = [];
  for (const match of source.matchAll(/fieldError\(\s*(['`])([^'`]+)\1\s*\)/g)) {
    if (match[2]) paths.push(match[2].replace(/\$\{[^}]*\}/g, '${}'));
  }
  return paths;
}

describe('per-field errors', () => {
  it('knows what the contracts call things', () => {
    expect(FIELD_NAMES.size).toBeGreaterThan(100);
    expect(FIELD_NAMES.has('title')).toBe(true);
    expect(FIELD_NAMES.has('priceMinor')).toBe(true);
  });

  it('only asks for field names the contracts define', () => {
    const unknown: string[] = [];
    for (const screen of screens) {
      for (const path of fieldErrorPaths(screen.source)) {
        // Nested paths arrive dotted and indexed (`options.0.text`); the leaf is the name.
        const leaf = path
          .split('.')
          .filter((part) => part && !/^\d+$/.test(part))
          .at(-1);
        if (leaf && !FIELD_NAMES.has(leaf)) unknown.push(`${screen.path} :: ${path}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('checks the templated paths too, not just the quoted ones', () => {
    /*
      The first version of this scan matched only `fieldError('name')`. A row inside a repeated
      group is addressed with a template literal — fieldError(`options.${index}.text`) — so the
      paths *most* likely to be wrong, the nested indexed ones in the question editor's option,
      pair and blank rows, were the ones it could not see.

      This asserts the scan reaches them, so the check above cannot quietly go blind again.
    */
    const editor = screens.find((s) => s.path.endsWith('question-banks/[bankId]/question-dialog.tsx'));
    expect(editor, 'question editor moved — update this test').toBeDefined();

    const paths = fieldErrorPaths(editor!.source);
    expect(paths).toContain('options.${}.text');
    expect(paths).toContain('options.${}.matchText');
    expect(paths).toContain('options.${}.blankIndex');
  });

  it('has no BFF route that flattens a failure to { error }', () => {
    /*
      §23 claimed "the BFF proxies are pipes and forward the body untouched". That is true of the
      `[...path]` proxies and was false of the ~40 hand-written routes, two of which were behind
      the very dialogs that round wired — so `/api/courses` and `/api/categories` gained
      `fieldError(...)` calls that could never fire. `/api/courses` was the sharpest case: it
      validates with `createCourseSchema` *before* the round trip, which is right, and then wrote
      `catch {` with no binding and returned "Please check the course details and try again."

      An assertion is the only form of that sentence that stays true, so the claim is now a test.
    */
    const routes = walk(join(WEB, 'app', 'api'), '.ts');
    const flattening = routes
      .map((path) => ({
        path: path.slice(WEB.length + 1).replace(/\\/g, '/'),
        source: readFileSync(path, 'utf8'),
      }))
      // `{ error: ... }` is still correct for the BFF's own guards — not signed in, unknown
      // operation, cross-site — which belong to no field and never reach a form's inputs.
      .filter((route) => /error: err\.message|error: (?:parsed|result)\.error/.test(route.source))
      .map((route) => route.path);

    expect(flattening).toEqual([]);
  });

  it('discards no ZodError it has already computed', () => {
    // `catch {` after a `schema.parse()` throws away the one thing that knows which field is
    // wrong. Eleven routes did this; the binding is what `zodProblem` needs.
    const offenders = walk(join(WEB, 'app', 'api'), '.ts')
      .map((path) => ({
        path: path.slice(WEB.length + 1).replace(/\\/g, '/'),
        source: readFileSync(path, 'utf8'),
      }))
      .filter((route) => /Schema\.parse\(|schema\.parse\(/.test(route.source))
      .filter((route) => /\}\s*catch\s*\{/.test(route.source))
      .map((route) => route.path);

    expect(offenders).toEqual([]);
  });

  it('never reads one response body twice', () => {
    /*
      A `Response` body is consumed once, so `capture(res)` and `problemMessage(res)` in the same
      handler means the second gets nothing.

      The first version of this test asked the question per *file* and failed on two that were
      correct: `certificates-client` and `finance-client` each hold several components, and a list
      that throws on `problemMessage` sitting beside a dialog that captures is not a double read of
      anything. The hazard is per function, so the check is too.
    */
    const offenders: string[] = [];
    for (const screen of screens) {
      // Every `function` keyword starts a new scope for this purpose; nested helpers only make the
      // window smaller, which cannot produce a false positive.
      for (const chunk of screen.source.split(/\bfunction\s/)) {
        if (/\bcapture\(res\)/.test(chunk) && /\bproblemMessage\(res\)/.test(chunk)) {
          offenders.push(screen.path);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** Builds a problem+json `Response` exactly as `ProblemFilter` would emit one. */
function problem(body: unknown, status = 422): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/problem+json' },
  });
}

describe('readProblem', () => {
  it('splits the banner message from the field messages', async () => {
    const result = await readProblem(
      problem({
        title: 'Validation failed',
        code: 'VALIDATION_FAILED',
        errors: [
          { field: 'title', message: 'String must contain at least 3 character(s)' },
          { field: 'priceMinor', message: 'Number must be greater than or equal to 0' },
        ],
      }),
    );

    expect(result.message).toBe('Validation failed');
    expect(result.fields.title).toBe('String must contain at least 3 character(s)');
    expect(result.fields.priceMinor).toBe('Number must be greater than or equal to 0');
  });

  it('carries a duplicate-key conflict to the field that is taken', async () => {
    // P2002. The API already maps the unique index's columns to field names, which is the one
    // error a form can never predict client-side — no local rule knows what else exists.
    const result = await readProblem(
      problem({ title: 'That already exists', errors: [{ field: 'slug', message: 'Already taken' }] }, 409),
    );

    expect(result.fields.slug).toBe('Already taken');
  });

  it('folds whole-object issues into the banner rather than losing them', async () => {
    // `(root)` is a refinement across two fields ("end must be after start"). Attached to a field
    // it would render on an input nobody can correct; dropped, it would vanish entirely.
    const result = await readProblem(
      problem({
        title: 'Validation failed',
        errors: [
          { field: '(root)', message: 'End date must be after the start date.' },
          { field: '(request)', message: 'Body must be an object.' },
        ],
      }),
    );

    expect(result.fields).toEqual({});
    expect(result.message).toContain('End date must be after the start date.');
    expect(result.message).toContain('Body must be an object.');
  });

  it('keeps the first message when one field has two problems', async () => {
    const result = await readProblem(
      problem({
        title: 'Validation failed',
        errors: [
          { field: 'email', message: 'Invalid email' },
          { field: 'email', message: 'String must contain at least 5 character(s)' },
        ],
      }),
    );

    expect(result.fields.email).toBe('Invalid email');
  });

  it('survives a body that is not problem+json at all', async () => {
    // 502s from a proxy, HTML error pages, and the BFF's own `{ error }` guard responses all land
    // here. None may throw — a form that crashes on an error response shows nothing at all.
    await expect(readProblem(new Response('<html>502</html>', { status: 502 }))).resolves.toEqual({
      message: '',
      fields: {},
    });
    await expect(readProblem(problem({ error: 'Not signed in' }, 401))).resolves.toEqual({
      message: 'Not signed in',
      fields: {},
    });
    await expect(readProblem(problem({ title: 'Nope', errors: 'not-an-array' }, 400))).resolves.toEqual({
      message: 'Nope',
      fields: {},
    });
  });

  it('ignores issues with no message', async () => {
    const result = await readProblem(
      problem({ title: 'Validation failed', errors: [{ field: 'title' }, { message: '' }] }),
    );
    expect(result.fields).toEqual({});
  });
});
