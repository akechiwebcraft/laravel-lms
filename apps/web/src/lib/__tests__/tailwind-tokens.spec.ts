import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import preset from '@akechi/ui/tailwind-preset';

/**
 * Every colour utility in the source must resolve to real CSS.
 *
 * This guards a defect that actually shipped and survived months of green CI. `text-danger-text`
 * was written at 50 call sites against a Tailwind key that did not exist — the preset declared
 * `danger: 'var(--danger)'`, a flat string with no `text` sub-key — so Tailwind matched nothing
 * and emitted no rule. Tailwind cannot warn about this: an unmatched class is indistinguishable
 * from a class belonging to some other tool. Every one of those elements silently inherited its
 * parent's colour instead.
 *
 * At most call sites that cost only the semantic red on an error banner. At two it was the sole
 * difference between states — a failing grade band rendered identically to a passing one, and a
 * job queue with failures looked healthy. **A design token that fails silently is worse than no
 * token**, and neither axe nor typecheck nor lint can see it, so it has to be a test.
 *
 * Written as a test rather than a CLI script on purpose: vitest already resolves TypeScript and
 * already runs in CI, so this needs no new dependency and no new pipeline step (CLAUDE.md
 * rule 13).
 *
 * **Deliberately narrow.** It judges only utilities whose first suffix segment names a colour
 * this design system defines — `text-danger-*`, `bg-surface-*`, `border-brand-*`. It says
 * nothing about `text-sm`, `text-left` or `border-2`: those belong to Tailwind's own scale, and
 * a checker that tried to know all of them would emit false positives forever and be disabled
 * within a week.
 */

const colors = preset.theme.extend.colors as Record<string, unknown>;

/**
 * Reproduce Tailwind's own flattening: a string value yields one name (`danger`), an object
 * yields `DEFAULT` as the bare name plus one per key (`danger`, `danger-text`).
 *
 * Reproducing that rule here is the whole trick — it is what lets the check tell `danger-text`
 * (real, now that the key exists) apart from `danger-txt` (a typo that renders as nothing).
 */
function flatten(value: unknown, prefix: string): string[] {
  if (typeof value === 'string') return [prefix];
  if (!value || typeof value !== 'object') return [];
  const out: string[] = [];
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'DEFAULT') out.push(prefix);
    else out.push(...flatten(nested, prefix ? `${prefix}-${key}` : key));
  }
  return out;
}

const valid = new Set<string>();
const families = new Set<string>();
for (const [name, value] of Object.entries(colors)) {
  families.add(name);
  for (const full of flatten(value, name)) valid.add(full);
}

/** The utilities that take a colour. */
const PROPS = ['text', 'bg', 'border', 'ring', 'divide', 'outline', 'fill', 'stroke', 'decoration'];
const PATTERN = new RegExp(`\\b(${PROPS.join('|')})-([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\\b`, 'g');

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const ROOTS = [
  resolve(__dirname, '..', '..'), // apps/web/src
  join(repoRoot, 'packages', 'ui', 'src'),
];

/**
 * Blank out comment bodies, keeping every newline so reported line numbers stay true.
 *
 * Needed because this file's own subject matter gets written *about*: a comment explaining that
 * `text-brand-fg` used to be broken contains the string `text-brand-fg`, and without this the
 * check would flag its own fix and stay red forever. Prose that names a class must not be
 * mistaken for a class.
 *
 * Block comments only, plus line comments that start a line. `//` is deliberately not stripped
 * mid-line: `https://…` inside a string literal would otherwise blank the rest of that line and
 * hide any real class sitting after it — a false negative, which is the far worse direction for
 * a check like this to fail in.
 */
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
    else if (/\.(tsx|ts)$/.test(full) && !full.endsWith('.spec.ts')) yield full;
  }
}

describe('tailwind colour utilities', () => {
  it('resolves every colour utility used in the source', () => {
    const problems: string[] = [];

    for (const root of ROOTS) {
      for (const file of sourceFiles(root)) {
        stripComments(readFileSync(file, 'utf8'))
          .split('\n')
          .forEach((line, i) => {
            for (const match of line.matchAll(PATTERN)) {
              const prop = match[1];
              const suffix = match[2];
              if (!prop || !suffix) continue;
              // Strip a Tailwind opacity modifier: `bg-danger/10` is `bg-danger` with alpha.
              const name = suffix.split('/')[0] ?? '';
              const family = name.split('-')[0] ?? '';
              // Not one of ours — Tailwind's own scale, or another tool's class.
              if (!families.has(family)) continue;
              if (valid.has(name)) continue;

              const options = [...valid].filter((v) => v === family || v.startsWith(`${family}-`));
              problems.push(
                `${relative(repoRoot, file)}:${i + 1}  ${prop}-${suffix}` +
                  `  ("${family}" defines: ${options.join(', ')})`,
              );
            }
          });
      }
    }

    expect(
      problems,
      'These classes emit no CSS. Add the key to packages/ui/src/tailwind-preset.ts (and the ' +
        'variable to packages/ui/src/styles/tokens.css, in all four theme blocks), or fix the class.',
    ).toEqual([]);
  });

  it('knows what a broken utility looks like', () => {
    // Guards the guard: if `flatten` ever stopped distinguishing string from object values,
    // every check above would vacuously pass and this suite would be worthless.
    expect(valid.has('danger')).toBe(true);
    expect(valid.has('danger-text')).toBe(true);
    expect(valid.has('danger-txt')).toBe(false);
    expect(valid.has('surface-muted')).toBe(true);
  });
});
