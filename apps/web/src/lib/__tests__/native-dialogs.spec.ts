import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The browser's own dialogs must not come back.
 *
 * `window.confirm` sat at 22 call sites and `window.prompt` at 3, gating things like deleting a
 * question bank, cancelling a class, refunding a payment and revoking a certificate. All 25 are
 * now `useConfirm()` / `usePrompt()`. The reasons they had to go, in the order they bite:
 *
 * - Some mobile browsers suppress both outright. `confirm()` then returns `false` and the action
 *   silently never happens; `prompt()` returns `null` and the button appears broken. A confirm
 *   step that cannot run is not a safety net, and neither failure reports itself.
 * - Neither can be translated. They render in the browser's UI language, not the user's — which
 *   in this product is a per-user setting the whole app otherwise honours (CLAUDE.md rule 17).
 * - Neither can show context. One unstyled string, so a list of six live classes asked "cancel
 *   this class?" six identical times, and a refund never showed the amount.
 * - `prompt` cannot mark a field required or validate it: a single space was an acceptable
 *   reason for revoking someone's certificate.
 * - They freeze the whole tab, including anything mid-flight, and their announcement has no
 *   relationship to the control that triggered it.
 *
 * A test rather than a lint rule for the same reason as `tailwind-tokens.spec.ts`: vitest already
 * runs in CI and needs no new dependency (CLAUDE.md rule 13).
 */

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const ROOTS = [
  resolve(__dirname, '..', '..'), // apps/web/src
  join(repoRoot, 'packages', 'ui', 'src'),
];

/**
 * Blank comment bodies, keeping newlines so line numbers stay true.
 *
 * Required here for the same reason the token check needs it, and more acutely: the migrated call
 * sites *explain* what they replaced, so the words `window.confirm` appear in prose right next to
 * the code that no longer calls it. Without this the check would flag its own fix.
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

/**
 * Bare `confirm(...)` and `alert(...)` are also globals, but both are common local names — this
 * file's own replacement is `const confirm = useConfirm()`. Matching the unqualified call would
 * flag every migrated site. `window.`-qualified is what the old code actually wrote, and is the
 * form worth the certainty.
 */
const PATTERN = /\bwindow\s*\.\s*(confirm|prompt|alert)\s*\(/g;

const REPLACEMENT: Record<string, string> = {
  confirm: 'useConfirm() from @akechi/ui',
  prompt: 'usePrompt() from @akechi/ui',
  alert: 'useToast() from @akechi/ui, or an inline <Field error> if it needs a decision',
};

describe('native browser dialogs', () => {
  it('are not used anywhere in the product', () => {
    const problems: string[] = [];

    for (const root of ROOTS) {
      for (const file of sourceFiles(root)) {
        stripComments(readFileSync(file, 'utf8'))
          .split('\n')
          .forEach((line, i) => {
            for (const match of line.matchAll(PATTERN)) {
              const which = match[1];
              if (!which) continue;
              problems.push(
                `${relative(repoRoot, file)}:${i + 1}  window.${which}()  → use ${REPLACEMENT[which]}`,
              );
            }
          });
      }
    }

    expect(
      problems,
      'Browser dialogs cannot be translated, cannot show context, cannot be validated, and are ' +
        'suppressed entirely by some mobile browsers — where the action then silently does nothing.',
    ).toEqual([]);
  });

  it('knows what a violation looks like', () => {
    // Guards the guard. If the pattern or the comment stripper ever stopped working, the check
    // above would pass vacuously and this suite would be worth nothing.
    const sample = [
      'if (!window.confirm(msg)) return;',
      'const r = window . prompt("why?");',
      'window.alert(oops);',
      '// window.confirm(msg) — prose about the old code, not a call',
      'const confirm = useConfirm();',
      'await confirm({ title });',
    ].join('\n');

    const found = [...stripComments(sample).matchAll(PATTERN)].map((m) => m[1]);
    expect(found).toEqual(['confirm', 'prompt', 'alert']);
  });
});
