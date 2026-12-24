import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The form-control class is imported, never pasted.
 *
 * It had been pasted 51 times across 49 files, and the copies had drifted into **six** heights:
 * `h-7` through `h-12`. `h-10` alone accounted for 49 of them and is on no scale at all — it sits
 * between `Button`'s `sm` (h-9) and `md` (h-11), so a control next to a button was reliably a
 * pixel or two out. Two of the copies had also picked up `focus-visible:ring-2` where every other
 * one used `focus:ring-1`, meaning the focus ring itself differed by screen.
 *
 * This is the class of defect a design system is supposed to make impossible, and `<Field>`'s own
 * docstring already said so — "it appeared as a ~180-character Tailwind string inline in dozens of
 * files, which is how the focus ring and the border colour drifted between screens". Saying it in
 * a comment did not stop the fifty-first copy. `controlClass()` is now exported from
 * `@akechi/ui`, and this is what holds the line.
 *
 * ### Why not just check for the string
 *
 * Because the drift is the point: matching one exact string would have caught 47 of the 51 copies
 * and missed the four that had diverged, which are precisely the ones worth catching. So the
 * signature below is the *shape* — a height, then the bordered-surface run — with everything in
 * between free.
 *
 * `packages/ui` is excluded: that is where the real definition lives.
 */

const webSrc = resolve(__dirname, '..', '..');
const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');

/**
 * A height class followed, within a short span, by the bordered-control run.
 *
 * The bounded `{0,80}` matters: without a limit this also matches a `<div>` that happens to be
 * `h-9` a hundred characters before an unrelated bordered child, which is a false positive that
 * would get the check disabled rather than obeyed.
 */
const PASTED_CONTROL = /"h-(7|8|9|10|11|12)[^"]{0,80}rounded-md border border-border bg-surface/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx$/.test(path) ? [path] : [];
  });
}

describe('form controls come from the design system', () => {
  it('no component pastes the control class', () => {
    const offences: string[] = [];

    for (const file of walk(webSrc)) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (PASTED_CONTROL.test(line)) {
            offences.push(`${relative(repoRoot, file)}:${i + 1}`);
          }
        });
    }

    expect(
      offences,
      `These paste the form-control class instead of importing it. Use ` +
        `\`controlClass('sm' | 'md', extra)\` from @akechi/ui, or better \`<Field>\`, which is the ` +
        `only thing that wires aria-invalid and aria-describedby:\n${offences.join('\n')}`,
    ).toEqual([]);
  });

  it('still recognises a pasted control', () => {
    // Guards against the regex being loosened until it matches nothing.
    const sample = 'className="h-10 w-full rounded-md border border-border bg-surface px-3"';
    expect(PASTED_CONTROL.test(sample)).toBe(true);
  });

  it('does not fire on an unrelated tall element', () => {
    // The bounded span is what keeps this true; a greedy pattern would fail here.
    const sample = 'className="h-9 items-center gap-2 text-sm text-fg"';
    expect(PASTED_CONTROL.test(sample)).toBe(false);
  });
});
