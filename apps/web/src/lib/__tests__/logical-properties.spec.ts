import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * No direction-specific CSS utility may name a physical side.
 *
 * The product renders Arabic. `app/layout.tsx` sets `dir="rtl"` from the locale and
 * `directionOf()` is unit-tested, so the *document* mirrors correctly — and underneath it the
 * stylesheet did not. There were 112 physical utilities (`ml-`, `pl-`, `text-left`, `border-l`,
 * `left-0`) and **zero** logical ones.
 *
 * That combination is worse than having no RTL support at all, because it half-works and so looks
 * finished. `dir="rtl"` flips flexbox order and the default text alignment on its own, which is
 * enough to make a screenshot look plausible; what it cannot flip is an explicit `ml-2`, a
 * `text-left`, a `border-l` or an absolutely positioned `left-0`. The result is a layout whose
 * blocks are mirrored and whose spacing, rules and toggles are not — indentation running the wrong
 * way, numeric columns aligning outward, and the switch knob on the wrong side of its track.
 *
 * ### Why a test and not a lint rule
 *
 * These are strings inside `className`. ESLint sees a string; Tailwind sees a class it happily
 * compiles; TypeScript sees nothing at all. No tool in the pipeline can tell `ml-2` from a typo
 * except one that knows this project has decided against it — so it has to be written down here,
 * the same argument `tailwind-tokens.spec.ts` makes about a token that resolves to nothing.
 *
 * ### The escape hatch
 *
 * A line ending in `rtl-exempt` is allowed through, for the rare case where a side genuinely is
 * physical rather than directional — a decoration anchored to the viewport, say. It has never been
 * needed so far. Requiring the marker on the line keeps the exemption visible in review rather
 * than buried in a config file.
 */

const webSrc = resolve(__dirname, '..', '..');
const uiSrc = resolve(__dirname, '..', '..', '..', '..', '..', 'packages', 'ui', 'src');
const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');

/**
 * `mr-2` → `me-2`, and so on. The `border-l`/`border-r` entries cover both the bare form (a 1px
 * side rule) and the widths, because `\b` falls between the letter and the following hyphen.
 */
const PHYSICAL: { pattern: RegExp; use: string }[] = [
  { pattern: /\bml-[0-9.]+\b/, use: 'ms-*' },
  { pattern: /\bmr-[0-9.]+\b/, use: 'me-*' },
  { pattern: /\bpl-[0-9.]+\b/, use: 'ps-*' },
  { pattern: /\bpr-[0-9.]+\b/, use: 'pe-*' },
  { pattern: /\btext-left\b/, use: 'text-start' },
  { pattern: /\btext-right\b/, use: 'text-end' },
  { pattern: /\bborder-l(-[0-9]+)?\b/, use: 'border-s' },
  { pattern: /\bborder-r(-[0-9]+)?\b/, use: 'border-e' },
  { pattern: /\bleft-(\[[^\]]+\]|[0-9.]+)/, use: 'start-*' },
  { pattern: /\bright-(\[[^\]]+\]|[0-9.]+)/, use: 'end-*' },
  { pattern: /\brounded-l(-|\b)/, use: 'rounded-s' },
  { pattern: /\brounded-r(-|\b)/, use: 'rounded-e' },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx$/.test(path) ? [path] : [];
  });
}

/**
 * Comments are stripped before scanning.
 *
 * Several of these files *describe* the migration in prose — "it used to be `ml-2`" — and a check
 * that failed on its own changelog would be dismissed as broken within a day. This is the same
 * `stripComments` shape `form-labels.spec.ts` uses, and for the same reason.
 */
function stripComments(source: string): string {
  const blanked = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return blanked
    .split('\n')
    .map((line) => (/^\s*(\/\/|\*)/.test(line) ? '' : line))
    .join('\n');
}

describe('direction-specific utilities are logical, not physical', () => {
  it('finds no physical side in any component', () => {
    const offences: string[] = [];

    for (const file of [...walk(webSrc), ...walk(uiSrc)]) {
      const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
      lines.forEach((line, i) => {
        if (line.includes('rtl-exempt')) return;
        for (const { pattern, use } of PHYSICAL) {
          const hit = pattern.exec(line);
          if (hit) {
            offences.push(`${relative(repoRoot, file)}:${i + 1}  ${hit[0]}  →  use ${use}`);
          }
        }
      });
    }

    expect(
      offences,
      `Physical direction utilities do not mirror under dir="rtl", so Arabic renders with ` +
        `left-to-right spacing inside a right-to-left document:\n${offences.join('\n')}`,
    ).toEqual([]);
  });

  it('knows what it is looking for', () => {
    // A check that cannot fail is a check nobody notices has stopped working.
    const sample = '<div className="ml-2 text-left border-l">';
    const caught = PHYSICAL.filter(({ pattern }) => pattern.test(sample));
    expect(caught.map((c) => c.use).sort()).toEqual(['border-s', 'ms-*', 'text-start']);
  });
});
