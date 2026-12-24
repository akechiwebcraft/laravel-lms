import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `aria-modal="true"` is a promise. Only two files are allowed to make it.
 *
 * The attribute tells assistive tech that everything outside the dialog is inert. Ten surfaces
 * asserted it and **none** of them made it true: no focus trap anywhere, no focus restoration
 * anywhere, no scroll lock anywhere, and six of the ten did not even close on Escape. So Tab
 * walked straight out into a page a screen-reader user had been told was empty, and closing
 * dropped a keyboard user at the top of the document with no way back to where they were.
 *
 * One of them carried a comment claiming it was "hand-rolled with the dialog contract" and
 * listing five things it did. It did three. That is the second time in this codebase a comment
 * has asserted a contract the code underneath did not implement, which is the reason this is a
 * test and not a convention: prose cannot be executed, and a reviewer reading the comment has
 * no reason to doubt it.
 *
 * All ten now use `<Dialog>` from `@akechi/ui`, which owns the trap, Escape, restoration and
 * scroll lock in one place with its own tests (`packages/ui/src/lib/focus-trap.ts`).
 */

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const webSrc = resolve(__dirname, '..', '..');
const uiSrc = join(repoRoot, 'packages', 'ui', 'src');

/**
 * The two legitimate exceptions, each for a reason the generic dialog cannot serve.
 *
 * - `dialog.tsx` **is** the implementation.
 * - `command-palette.tsx` is a combobox: `aria-activedescendant`, arrow-key navigation, and an
 *   Escape that sometimes cancels an inner naming step rather than the palette. It implements
 *   the contract itself, including the focus restoration it was missing.
 * - `app-shell.tsx` is the mobile navigation drawer — a side sheet, not a centred panel, with its
 *   own trap added when mobile navigation was made reachable at all.
 */
const ALLOWED = [
  'packages/ui/src/components/dialog.tsx',
  'apps/web/src/components/command-palette.tsx',
  'apps/web/src/components/layout/app-shell.tsx',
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
    else if (/\.tsx$/.test(full)) yield full;
  }
}

describe('modal dialog contract', () => {
  it('is only claimed by components that implement it', () => {
    const offenders: string[] = [];

    for (const root of [webSrc, uiSrc]) {
      for (const file of sourceFiles(root)) {
        const rel = relative(repoRoot, file).replace(/\\/g, '/');
        if (ALLOWED.includes(rel)) continue;
        if (/aria-modal/.test(stripComments(readFileSync(file, 'utf8')))) {
          offenders.push(rel);
        }
      }
    }

    expect(
      offenders,
      'aria-modal="true" tells assistive tech the rest of the page is inert. Use <Dialog> from ' +
        '@akechi/ui, which traps Tab, closes on Escape, restores focus to the opener and locks ' +
        'body scroll — or implement all four and add the file to ALLOWED with the reason.',
    ).toEqual([]);
  });

  it('knows what a violation looks like', () => {
    // Guards the guard: if the comment stripper swallowed too much, the check above would pass
    // vacuously for every file in the repo.
    const sample = ['<div role="dialog" aria-modal="true">', '// aria-modal in prose is not a claim'].join(
      '\n',
    );
    const stripped = stripComments(sample);
    expect(/aria-modal/.test(stripped)).toBe(true);
    expect(stripped.split('\n')[1]).toBe('');
  });
});
