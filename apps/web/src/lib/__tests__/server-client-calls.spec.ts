import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A Server Component may render a Client Component. It may not **call a function** from one.
 *
 * React draws the boundary at values, not at files: a `'use client'` module's exports become client
 * references on the server, so `<Button/>` renders fine and `controlClass()` throws
 * *"Attempted to call controlClass() from the server but controlClass is on the client."*
 *
 * ### The bug this was written for
 *
 * `controlClass()` — a pure function that joins two strings — was exported from `field.tsx`, which
 * carries `'use client'` because `Field` uses `useId`. Consolidating 51 pasted control classes onto
 * it put calls into three **server** components: `students/page.tsx`, `teachers/page.tsx` and
 * `courses/catalog-filters.tsx`.
 *
 * All three threw at render. And each of those pages wraps its body in `try/catch` to turn an API
 * failure into an honest error state — so the throw was caught and shown as **"Could not load the
 * student list."** Two directories were dark, blaming the network, because of a layout helper. The
 * fix was to move the function to `lib/control-class.ts`, which has no directive and so is callable
 * from both sides.
 *
 * ### Why every existing gate missed it
 *
 * `tsc` passes: the import and the call are perfectly typed. ESLint passes. All 151 unit tests pass
 * — they exercise the function directly, in a Node environment with no server/client split. The
 * production build passes, because the boundary is enforced at *render* time, not at compile time.
 * The e2e suite caught it, but only after a stack had been brought up and only as four failures
 * that read like a broken API.
 *
 * So: a source-scanning test, checking the one thing none of the others can see — whether a file
 * without `'use client'` imports a runtime value from a file that has it.
 */

const webSrc = resolve(__dirname, '..', '..');
const uiSrc = resolve(__dirname, '..', '..', '..', '..', '..', 'packages', 'ui', 'src');
const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx?$/.test(path) ? [path] : [];
  });
}

const isClientModule = (source: string): boolean => /^\s*(['"])use client\1/m.test(source.slice(0, 400));

/**
 * Every value `@akechi/ui` exports from a `'use client'` module.
 *
 * Derived from the package rather than hardcoded, so a primitive that gains a directive tomorrow is
 * covered without anyone remembering to add it here.
 */
function clientExportsOfUi(): Map<string, string> {
  const owners = new Map<string, string>();
  for (const file of walk(uiSrc)) {
    const source = readFileSync(file, 'utf8');
    if (!isClientModule(source)) continue;
    // `export function foo`, `export const foo`, `export class Foo` — values, not types.
    for (const m of source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+(\w+)/gm)) {
      if (m[1]) owners.set(m[1], relative(repoRoot, file));
    }
  }
  return owners;
}

/** Names imported as values from `@akechi/ui`, skipping `type` specifiers. */
function valueImportsFromUi(source: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@akechi\/ui'/gs)) {
    for (const raw of (m[1] ?? '').split(',')) {
      const name = raw.trim();
      if (!name || name.startsWith('type ')) continue;
      names.push(name.split(/\s+as\s+/)[0]!.trim());
    }
  }
  return names;
}

describe('server components do not call into client modules', () => {
  const clientExports = clientExportsOfUi();

  it('knows which @akechi/ui exports live behind a client boundary', () => {
    // If this ever finds nothing, the scan below is vacuously green.
    expect(clientExports.size).toBeGreaterThan(0);
  });

  it('no server component calls a function exported from a client module', () => {
    const offences: string[] = [];

    for (const file of walk(webSrc)) {
      const source = readFileSync(file, 'utf8');
      if (isClientModule(source)) continue; // client → client is fine

      for (const name of valueImportsFromUi(source)) {
        const owner = clientExports.get(name);
        if (!owner) continue;
        // Rendering is legal (`<Button/>`); calling is not (`controlClass(...)`). Only flag a call.
        const called = new RegExp(`(?<![\\w.<])${name}\\s*\\(`).test(source);
        if (called) {
          offences.push(
            `${relative(repoRoot, file)} calls ${name}(), exported from ${owner} which is 'use client'`,
          );
        }
      }
    }

    expect(
      offences,
      'A Server Component may render a Client Component but not call a function from one — it ' +
        'throws at render time, and on a page with a try/catch around its body that surfaces as a ' +
        'data-loading error rather than as a bug. Move the helper to a module with no directive:\n' +
        offences.join('\n'),
    ).toEqual([]);
  });
});
