import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A Server Component may not pass a **function** to a Client Component.
 *
 * The companion rule to `server-client-calls.spec.ts`, in the other direction. That one catches a
 * server module *calling* a value from a `'use client'` module; this one catches it *handing one
 * over*. Props cross the boundary as an RSC payload, and a function has no serialization — React
 * refuses it outright: *"Functions cannot be passed directly to Client Components unless you
 * explicitly expose it by marking it with 'use server'."*
 *
 * It is an error, not a warning. The nearest error boundary catches it, so the screen renders its
 * failure state and the console message is the only evidence.
 *
 * ### The bug this was written for
 *
 * `(app)/courses/page.tsx` — the learner course catalog, a server component by design, because the
 * API decides which courses are published and whether the reader is already enrolled — passed
 * `hrefFor={(n) => pageHref('/courses', { q, level, categoryId }, n)}` to `<ListPagination>`, which
 * is `'use client'`. Every render threw. The catalog was dark: no list, no empty state, just the
 * boundary's error.
 *
 * Three specs across `catalog`, `assessment` and `attempt` had been failing on it, on main, for as
 * long as it had been there — and nobody knew, because nothing in CI ran Playwright. It was found by
 * reading a browser console, which is not a method that scales, hence this file.
 *
 * ### Why every existing gate missed it
 *
 * `tsc` passes: `hrefFor: (page: number) => string` is exactly the declared type, and TypeScript has
 * no notion of which side of the boundary a module sits on. ESLint passes. The unit suite passes,
 * because it never renders across a boundary. `next build` passes, because the failure is at render.
 * And axe passes, because an error boundary's output is perfectly accessible.
 *
 * ### The limit of this check, stated
 *
 * It sees a function passed **directly** as an attribute value. It does not see one nested inside an
 * object — `labels={{ page: (n) => ... }}` is equally unserializable and equally fatal, and this
 * would not catch it. Widening the check that far needs a real parser rather than brace counting;
 * until then the direct case is the one that has actually bitten, and a narrow check that fires is
 * worth more than a broad one that nobody trusts.
 */

const webSrc = resolve(__dirname, '..', '..');
const uiSrc = resolve(__dirname, '..', '..', '..', '..', '..', 'packages', 'ui', 'src');
const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx$/.test(path) ? [path] : [];
  });
}

const isClientModule = (source: string): boolean => /^\s*(['"])use client\1/m.test(source.slice(0, 400));

/** Component names a module exports, by the two shapes this codebase uses. */
function exportedComponents(source: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(/export\s+(?:async\s+)?function\s+([A-Z]\w*)/g)) names.push(m[1]!);
  for (const m of source.matchAll(/export\s+const\s+([A-Z]\w*)\s*[:=]/g)) names.push(m[1]!);
  return names;
}

/**
 * The opening tag of every `<Name …>` in a source file.
 *
 * Brace-counted rather than regexed. A naive `<[^<>]*>` cannot work here, because the thing being
 * looked for — `=>` — contains the character that would end the match, so every arrow function in a
 * prop truncates the tag and hides exactly what this file exists to find. Arrow bodies only ever
 * appear inside `{…}`, so a `>` at brace depth zero is the real end of the tag.
 */
export function openingTagOf(source: string, from: number): string | null {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return source.slice(from, i + 1);
    else if (c === '<' && depth === 0 && i > from) return null; // a nested tag: not a simple element
  }
  return null;
}

/** Does this opening tag hand a function straight to a prop? */
const FUNCTION_VALUE = /=\{\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>|=\{\s*(?:async\s+)?function\b/;

const webFiles = walk(webSrc);
const uiFiles = walk(uiSrc);

/** Every client-component name in the app and in the design system. */
const clientComponents = new Set<string>();
for (const file of [...webFiles, ...uiFiles]) {
  const source = readFileSync(file, 'utf8');
  if (isClientModule(source)) for (const name of exportedComponents(source)) clientComponents.add(name);
}

describe('server → client props', () => {
  it('found the client components to check against', () => {
    // Derived, not hardcoded, so a primitive that gains a directive tomorrow is covered without
    // anyone remembering. A zero here would make the assertion below vacuous.
    expect(clientComponents.size).toBeGreaterThan(20);
    expect(clientComponents.has('ListPagination')).toBe(true);
  });

  it('never passes a function prop from a server module to a client component', () => {
    const offenders: string[] = [];

    for (const file of webFiles) {
      const source = readFileSync(file, 'utf8');
      if (isClientModule(source)) continue;

      for (const name of clientComponents) {
        const marker = new RegExp(`<${name}(?=[\\s/>])`, 'g');
        for (const hit of source.matchAll(marker)) {
          const tag = openingTagOf(source, hit.index);
          if (tag && FUNCTION_VALUE.test(tag)) {
            const line = source.slice(0, hit.index).split('\n').length;
            offenders.push(`${relative(repoRoot, file)}:${line} → <${name} …> receives a function`);
          }
        }
      }
    }

    expect(
      offenders,
      'A Server Component cannot pass a function to a Client Component — React has no way to ' +
        'serialize it, and the render throws into the nearest error boundary, so the screen shows ' +
        'its error state and nothing else says why. Pass serializable values and build the function ' +
        'on the client side of the boundary, as `ListPagination` does with `basePath` + `params`.',
    ).toEqual([]);
  });

  describe('the scanner itself', () => {
    const tagFor = (src: string) => openingTagOf(src, src.indexOf('<'));

    it('reads past an arrow function in a prop rather than stopping at its >', () => {
      const tag = tagFor('<ListPagination page={1} hrefFor={(n) => href(n)} label="x" />');
      expect(tag).toContain('label="x"');
      expect(FUNCTION_VALUE.test(tag!)).toBe(true);
    });

    it('flags the exact defect this was written for', () => {
      const tag = tagFor(
        '<ListPagination\n  page={data.page}\n  hrefFor={(n) => pageHref("/courses", { q, level }, n)}\n/>',
      );
      expect(FUNCTION_VALUE.test(tag!)).toBe(true);
    });

    it('flags an inline event handler too', () => {
      expect(FUNCTION_VALUE.test(tagFor('<Button onClick={() => save()} />')!)).toBe(true);
    });

    it('flags a bare-parameter arrow and an async one', () => {
      expect(FUNCTION_VALUE.test(tagFor('<X render={row => row.id} />')!)).toBe(true);
      expect(FUNCTION_VALUE.test(tagFor('<X onSave={async () => act()} />')!)).toBe(true);
    });

    it('allows the serializable shape', () => {
      const tag = tagFor('<ListPagination page={1} basePath="/courses" params={{ q, level }} />');
      expect(FUNCTION_VALUE.test(tag!)).toBe(false);
    });

    it('allows a plain identifier, a string and a number', () => {
      expect(FUNCTION_VALUE.test(tagFor('<X items={rows} label="a" page={2} />')!)).toBe(false);
    });
  });
});
