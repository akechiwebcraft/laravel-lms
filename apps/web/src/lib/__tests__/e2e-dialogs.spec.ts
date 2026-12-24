import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * No e2e spec may wait for a dialog the product no longer raises.
 *
 * The missing half of `native-dialogs.spec.ts`. That one bans `window.confirm` and `window.prompt`
 * in app source, and it works — all 25 call sites are `useConfirm()` / `usePrompt()` since §14. What
 * nothing checked is the other side of the same migration: **eight Playwright specs were still
 * registering `page.on('dialog', …)` handlers for dialogs that are never raised.**
 *
 * A handler that never fires is not itself an error — Playwright is perfectly happy. The cost is the
 * assertion after it, which waits for the result of a confirmation nobody gave, and then reports a
 * timeout against whatever it was looking for. So `assessment.spec.ts` said a section heading never
 * appeared, `courses.spec.ts` said a row would not delete, `attempt.spec.ts` said a paper would not
 * submit. Three unrelated features, one cause, and every one of them had been failing on main since
 * §14 landed — unseen, because nothing in CI ran Playwright.
 *
 * That is the shape worth guarding against: a migration that lands in the product and leaves the
 * tests describing the old world. The tests then fail for a reason that has nothing to do with what
 * they were written to prove, which is the most expensive kind of red.
 *
 * ### Why a source scan and not just "the suite would catch it"
 *
 * The suite *did* catch it, and that was the problem — it caught it as eight unrelated feature
 * failures rather than as one stale assumption, and it took a browser and a running database to say
 * even that. This runs in milliseconds, in the unit suite, and names the cause.
 *
 * Use `acceptConfirm(page)` / `answerPrompt(page, label, value)` from `e2e/helpers.ts`.
 */

const e2eDir = resolve(__dirname, '..', '..', '..', 'e2e');
const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');

/**
 * Blank comment bodies, keeping newlines so line numbers stay true.
 *
 * The migrated specs *explain* what they replaced, so `page.on('dialog', …)` appears in prose right
 * beside the code that no longer calls it — and this file's own docstring says it three times. Without
 * this the check flags its own fix, which is how a guard gets deleted instead of obeyed.
 */
function stripComments(source: string): string {
  const blanked = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return blanked
    .split('\n')
    .map((line) => (/^\s*(\/\/|\*)/.test(line) ? '' : line.replace(/\s\/\/.*$/, '')))
    .join('\n');
}

/** `page.on('dialog'`, `page.once("dialog"`, and the same through any other variable name. */
const NATIVE_DIALOG = /\.\s*(?:on|once|addListener)\s*\(\s*(['"])dialog\1/;

const specs = readdirSync(e2eDir)
  .filter((f) => /\.(spec|ts)$/.test(f))
  .map((f) => ({ path: join(e2eDir, f), source: readFileSync(join(e2eDir, f), 'utf8') }));

describe('e2e specs and the app’s dialogs', () => {
  it('found the specs to scan', () => {
    // A path that stops resolving would make the assertion below vacuous.
    expect(specs.length).toBeGreaterThan(20);
    expect(specs.some((s) => s.path.endsWith('helpers.ts'))).toBe(true);
  });

  it('never registers a handler for a native dialog', () => {
    const offenders: string[] = [];

    for (const { path, source } of specs) {
      const clean = stripComments(source);
      clean.split('\n').forEach((line, i) => {
        if (NATIVE_DIALOG.test(line)) {
          offenders.push(`${relative(repoRoot, path)}:${i + 1} — ${line.trim().slice(0, 90)}`);
        }
      });
    }

    expect(
      offenders,
      'The product raises no native dialogs — §14 replaced all 25 `window.confirm` / ' +
        '`window.prompt` call sites with `useConfirm()` / `usePrompt()`, and ' +
        '`native-dialogs.spec.ts` keeps them gone. A `page.on("dialog", …)` handler therefore never ' +
        'fires, and the assertion after it waits for a confirmation nobody gave. Use ' +
        '`acceptConfirm(page)` or `answerPrompt(page, label, value)` from `e2e/helpers.ts`.',
    ).toEqual([]);
  });

  it('gives the specs a helper to use instead', () => {
    // The rule above is only fair if the alternative exists; asserting it here means a rename of the
    // helper fails loudly rather than leaving the message above pointing at nothing.
    const helpers = specs.find((s) => s.path.endsWith('helpers.ts'));
    expect(helpers).toBeDefined();
    expect(helpers!.source).toMatch(/export async function acceptConfirm\(/);
    expect(helpers!.source).toMatch(/export async function answerPrompt\(/);
  });

  describe('the scanner itself', () => {
    it('flags every shape the specs actually used', () => {
      for (const line of [
        "    page.once('dialog', (dialog) => void dialog.accept());",
        "    page.once('dialog', (d) => void d.accept());",
        "    page.on('dialog', (d) => d.accept());",
        '    page.once("dialog", (d) => d.dismiss());',
      ]) {
        expect(NATIVE_DIALOG.test(line), line).toBe(true);
      }
    });

    it('leaves the replacement alone', () => {
      expect(NATIVE_DIALOG.test('    await acceptConfirm(page);')).toBe(false);
      expect(NATIVE_DIALOG.test("    const dialog = page.getByRole('dialog');")).toBe(false);
      expect(NATIVE_DIALOG.test("    await expect(page.getByRole('dialog')).toHaveCount(0);")).toBe(false);
    });

    it('does not read prose as code', () => {
      const prose = "// this used to be page.once('dialog', d => d.accept())";
      expect(NATIVE_DIALOG.test(stripComments(prose))).toBe(false);
    });

    it('does not read a trailing comment as code', () => {
      const line = "    await acceptConfirm(page); // was page.on('dialog', d => d.accept())";
      expect(NATIVE_DIALOG.test(stripComments(line))).toBe(false);
    });
  });
});
