import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every form control must have an accessible name.
 *
 * A control with no name is announced as "edit text" or "combobox" and nothing else, so a screen
 * reader user is asked to fill in a field whose purpose is unstated. WCAG 4.1.2 / 3.3.2.
 *
 * ### The finding this was written for, and the false alarm before it
 *
 * A first, sloppier version of this scan reported **74** unlabelled controls. All but one were
 * false: it matched `htmlFor="literal"` but not `htmlFor={\`mark-${question.id}\`}`, which is how
 * every control inside a list is written here. Fixing the scan took the count to **1** — and had
 * those 74 been "fixed" on sight, the result would have been dozens of redundant `aria-label`s
 * quietly overriding correct visible labels, which is worse than the imagined problem, because an
 * `aria-label` wins over the `<label>` a sighted user is reading aloud to someone on the phone.
 *
 * The one real finding was the ⌘K palette input — the product's primary search surface, a
 * `role="combobox"` carrying only a placeholder. A placeholder is not an accessible name: it is
 * inconsistently exposed and it disappears the moment you type.
 *
 * The lesson is in the scan, not the fix: **a check that over-reports gets "fixed" by silencing
 * it**, and silencing an a11y check with `aria-label` produces something that passes every
 * automated tool while being worse for the person the tool is proxying for.
 *
 * ### What counts as a name
 *
 * `aria-label`, `aria-labelledby`, a `<label htmlFor>` whose value matches the control's `id`
 * (compared as raw source text, so template literals match), or a wrapping `<label>`. Anything
 * that is not a text entry — checkbox, radio, hidden, submit, button — is out of scope, as are
 * `<Field>`-wrapped controls, which get their name from the component (`packages/ui`).
 */

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const webSrc = resolve(__dirname, '..', '..');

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

/**
 * The raw source text of an attribute's value, braces and all.
 *
 * Comparing raw text rather than a resolved value is the trick that makes template literals work:
 * `id={`mark-${q.id}`}` and `htmlFor={`mark-${q.id}`}` are different expressions producing the
 * same string at runtime, and identical characters here.
 */
function attrValues(source: string, name: string): string[] {
  const re = new RegExp(`${name}=(\\{(?:[^{}]|\\{[^{}]*\\})*\\}|"[^"]*")`, 'g');
  return [...source.matchAll(re)].map((m) => m[1] ?? '');
}

/** Controls that take typed input. Checkboxes and radios are named by their own label patterns. */
const SKIP_TYPES = /type="(hidden|checkbox|radio|submit|button|reset|image|file)"/;

export function unnamedControls(source: string, file = ''): string[] {
  const src = stripComments(source);
  const labelled = new Set(attrValues(src, 'htmlFor'));
  const found: string[] = [];

  for (const match of src.matchAll(/<(input|textarea|select)\b((?:[^<>]|\{[^{}]*\})*?)(\/>|>)/g)) {
    const attrs = match[2] ?? '';
    if (SKIP_TYPES.test(attrs)) continue;
    if (/aria-label|aria-labelledby/.test(attrs)) continue;

    const id = attrValues(attrs, 'id')[0];
    if (id && labelled.has(id)) continue;

    // Implicit labelling — the control sits between a <label> and its </label>.
    const before = src.slice(0, match.index);
    if (before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;

    found.push(`${file}:${before.split('\n').length}  <${match[1]}${id ? ` id=${id}` : ' (no id)'}>`);
  }
  return found;
}

describe('form controls', () => {
  it('all have an accessible name', () => {
    const problems: string[] = [];
    for (const file of sourceFiles(webSrc)) {
      problems.push(
        ...unnamedControls(readFileSync(file, 'utf8'), relative(repoRoot, file).replace(/\\/g, '/')),
      );
    }

    expect(
      problems,
      'A control with no name is announced as "edit text" and nothing else. Add a <label htmlFor>, ' +
        'or use <Field> from @akechi/ui. Reach for aria-label only when there is no visible label ' +
        'to point at — it overrides one if there is.',
    ).toEqual([]);
  });

  it('recognises each way of naming a control, and the absence of one', () => {
    // Guards the guard. The template-literal case is here because getting it wrong is what made
    // the first version of this scan report 74 false positives.
    expect(unnamedControls('<input id="a" /><label htmlFor="a">A</label>')).toEqual([]);
    expect(unnamedControls('<label htmlFor={`m-${q.id}`}>M</label><input id={`m-${q.id}`} />')).toEqual([]);
    expect(unnamedControls('<input aria-label="Search" />')).toEqual([]);
    expect(unnamedControls('<label>Name<input /></label>')).toEqual([]);
    expect(unnamedControls('<input type="checkbox" />')).toEqual([]);

    expect(unnamedControls('<input placeholder="Search…" />')).toHaveLength(1);
    expect(unnamedControls('<label htmlFor="a">A</label><input id="b" />')).toHaveLength(1);
    // A closed label before the control does not reach it.
    expect(unnamedControls('<label>Other</label><input />')).toHaveLength(1);
  });
});
