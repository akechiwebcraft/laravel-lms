import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Bare `router.refresh()` must only ever decrease.
 *
 * ### Why it is a defect
 *
 * `router.refresh()` returns `void` and cannot be awaited, but it is not synchronous — it asks the
 * server for a fresh render and swaps it in when that arrives. Every call site paired it with a
 * busy flag cleared in a `finally`:
 *
 * ```ts
 * try {
 *   const res = await fetch(url, { method: 'DELETE' });
 *   if (res.ok) router.refresh();
 * } finally {
 *   setBusy(false);   // runs now; the new render has not arrived
 * }
 * ```
 *
 * So the spinner stops while the screen still shows the old data — the deleted row still present,
 * the new record still absent. A flicker on a fast connection; seconds on the 3G a coaching centre
 * actually runs on. The natural response is to press the button again, and for a **create** that
 * makes a second record. `useTransition` appeared **zero** times in the app.
 *
 * `useRefresh()` (`src/lib/use-refresh.ts`) wraps the call in a transition so `refreshing` stays
 * true until the new render is applied. See `docs/adr/0015-server-refresh-over-client-cache.md`
 * for why this rather than a client cache.
 *
 * ### This started as a ratchet and is now a ban
 *
 * There were 111 call sites across 65 files, so the first version of this test fixed a count and
 * let it only fall — converting them all blind would have been a large unverifiable diff. All 111
 * are now done, and what remains is not debt: **three sites are legitimately bare** and are listed
 * below with their reason.
 *
 * The distinction is real. Everywhere else, a refresh means "stay here and re-render", and the
 * pending state is the point. Those three navigate *and* refresh: the refresh drops the client
 * router cache so the destination renders against the session or enrolment the request just
 * created. There is no button left to keep busy — the component is being unmounted — and wrapping
 * a `replace` + `refresh` pair in a transition would only add a way for the two to interleave.
 */

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const webSrc = resolve(__dirname, '..', '..');

/**
 * The navigate-then-refresh sites, which are correct as they are.
 *
 * Adding to this list means claiming a call site is leaving the page. If it is not — if the user
 * stays and watches the same screen — it belongs on `useRefresh()` instead, or the spinner stops
 * before the data arrives.
 */
const NAVIGATE_THEN_REFRESH = [
  'apps/web/src/app/(auth)/login/login-form.tsx',
  'apps/web/src/app/(auth)/invite/[token]/accept-invitation-form.tsx',
  'apps/web/src/app/(auth)/signup/signup-form.tsx',
  'apps/web/src/app/(app)/courses/[courseId]/join-course.tsx',
];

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

describe('router.refresh()', () => {
  it('is only called bare where the component is navigating away', () => {
    const offenders: string[] = [];

    for (const file of sourceFiles(webSrc)) {
      // The hook itself is the one place the call belongs.
      if (file.endsWith('use-refresh.ts')) continue;
      const rel = relative(repoRoot, file).replace(/\\/g, '/');
      if (NAVIGATE_THEN_REFRESH.includes(rel)) continue;

      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (/\brouter\s*\.\s*refresh\s*\(\)/.test(line)) offenders.push(`${rel}:${i + 1}`);
        });
    }

    expect(
      offenders,
      "Use useRefresh() from src/lib/use-refresh.ts and include `refreshing` in the control's " +
        'loading state. Otherwise the spinner stops before the new data arrives, and on a create ' +
        'the user presses again and makes a second record. If this site really does navigate away, ' +
        'add it to NAVIGATE_THEN_REFRESH with a comment saying where it goes.',
    ).toEqual([]);
  });

  it('has a hook that is actually used', () => {
    // Guards the guard: if useRefresh were deleted or never adopted, the check above would pass
    // for the wrong reason — nothing calling refresh at all reads identically to everything
    // calling it correctly.
    let adopters = 0;
    for (const file of sourceFiles(webSrc)) {
      if (file.endsWith('use-refresh.ts')) continue;
      if (/useRefresh\s*\(\)/.test(readFileSync(file, 'utf8'))) adopters++;
    }
    expect(adopters).toBeGreaterThan(50);
  });

  it('still recognises the allowlisted files', () => {
    // A rename would silently re-admit a bare call under a path nothing matches.
    for (const rel of NAVIGATE_THEN_REFRESH) {
      expect(existsSync(join(repoRoot, rel)), `${rel} is allowlisted but does not exist`).toBe(true);
    }
  });
});
