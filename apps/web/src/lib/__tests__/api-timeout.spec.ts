import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Nothing on the server may call the API without a timeout.
 *
 * Node's `fetch` has **no default timeout**. An API that accepts the connection and then never
 * answers — a deadlocked query, a black-holed route, a container mid-OOM — held the Next request
 * open indefinitely. The browser's own `fetch` has no timeout either, so the button that started it
 * spun for ever with no error and nothing to retry, while the server kept the socket and, for a
 * page render, the half-built React tree. Under real traffic those accumulate until Next runs out
 * of connections, and a slow dependency becomes an outage of something that was still healthy.
 *
 * It was wrong in 31 places because it was written 31 times: thirty proxy routes each declared
 * their own `const API_URL` and called bare `fetch`, and `api-client.ts` did the same. Both now go
 * through `lib/server/api-fetch.ts`, which owns the base URL and the bound.
 *
 * A test rather than a lint rule for the same reason as its siblings here: vitest already runs in
 * CI and needs no new dependency (CLAUDE.md rule 13).
 */

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const webSrc = resolve(__dirname, '..', '..');

/**
 * Server-side code only. Client components calling `fetch('/api/...')` hit this app's own proxy
 * routes over the browser's stack, which is a different failure mode with a different fix (the
 * user can see it stall and can navigate away) and is out of scope here.
 */
const SERVER_DIRS = [join(webSrc, 'app', 'api'), join(webSrc, 'lib', 'server')];

/** The two places allowed to hold a bare `fetch` — they are the implementation of the bound. */
const OWNERS = ['apps/web/src/lib/server/api-fetch.ts', 'apps/web/src/lib/server/api-client.ts'];

function stripComments(source: string): string {
  const blanked = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return blanked
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line))
    .join('\n');
}

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* sourceFiles(full);
    else if (/\.tsx?$/.test(full) && !full.endsWith('.spec.ts')) yield full;
  }
}

describe('server-side API calls', () => {
  it('all go through apiFetch, so none can hang for ever', () => {
    const offenders: string[] = [];

    for (const dir of SERVER_DIRS) {
      for (const file of sourceFiles(dir)) {
        const rel = relative(repoRoot, file).replace(/\\/g, '/');
        if (OWNERS.includes(rel)) continue;

        stripComments(readFileSync(file, 'utf8'))
          .split('\n')
          .forEach((line, i) => {
            // `apiFetch(` contains no word boundary before `fetch`, so \b keeps it out.
            if (/(?<![.\w])fetch\s*\(/.test(line)) offenders.push(`${rel}:${i + 1}`);
          });
      }
    }

    expect(
      offenders,
      'Use apiFetch() from lib/server/api-fetch.ts. A bare fetch has no timeout, so an API that ' +
        'stops answering holds this request — and eventually every request — open indefinitely.',
    ).toEqual([]);
  });

  it('does not let the base URL be declared twice', () => {
    // Thirty copies of the base URL is how half a deployment ends up pointing at the wrong API,
    // and is why the missing timeout had to be fixed in thirty places rather than one.
    const declarers: string[] = [];
    for (const dir of SERVER_DIRS) {
      for (const file of sourceFiles(dir)) {
        const rel = relative(repoRoot, file).replace(/\\/g, '/');
        if (rel === 'apps/web/src/lib/server/api-fetch.ts') continue;
        if (/const API_URL\s*=/.test(stripComments(readFileSync(file, 'utf8')))) declarers.push(rel);
      }
    }
    expect(declarers, 'Import API_URL from lib/server/api-fetch.ts instead of redeclaring it.').toEqual([]);
  });

  it('knows what a violation looks like', () => {
    // Guards the guard. `apiFetch(` must not match, or the check would pass everywhere by
    // accident and this file would be decoration.
    const bare = /(?<![.\w])fetch\s*\(/;
    expect(bare.test('const r = await fetch(url);')).toBe(true);
    expect(bare.test('  fetch(`${API_URL}/x`, {})')).toBe(true);
    expect(bare.test('const r = await apiFetch(url);')).toBe(false);
    expect(bare.test('res.headers.get("x")')).toBe(false);
  });
});
