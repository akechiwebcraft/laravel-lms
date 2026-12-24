import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * No screen may define a component with the same name as a design-system primitive.
 *
 * `admin/site` had its own `Field`: same label markup, same pasted control class, shadowing the
 * one in `@akechi/ui`. Nothing looked wrong — the rendered result was near-identical — and that is
 * the problem with this class of duplicate. What the local copy could not do was carry an error,
 * because it had no `aria-invalid`/`aria-describedby` to carry one with, so the thirteen inputs
 * behind it were structurally unable to show per-field validation no matter how the form was
 * wired. A second copy of a primitive is a second place for accessibility to be missing.
 *
 * The adapter shape stays legal: a local `Field` that *renders* `@akechi/ui`'s is fine, since the
 * primitive still owns the markup. This checks the name is not bound to a fresh implementation.
 */

const SRC = join(__dirname, '..', '..');
const UI_INDEX = join(SRC, '..', '..', '..', 'packages', 'ui', 'src', 'index.ts');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx$/.test(path) ? [path] : [];
  });
}

/** The component names `@akechi/ui` exports — derived, so a new primitive is covered on arrival. */
function primitiveNames(): Set<string> {
  const source = readFileSync(UI_INDEX, 'utf8');
  const names = new Set<string>();
  for (const match of source.matchAll(/^\s*(?:export \{ )?(?:default as )?([A-Z]\w+)[,\s}]/gm)) {
    if (match[1]) names.add(match[1]);
  }
  // `type Foo` exports are not components; the check below only cares about value declarations.
  for (const match of source.matchAll(/\btype ([A-Z]\w+)/g)) if (match[1]) names.delete(match[1]);
  return names;
}

const PRIMITIVES = primitiveNames();

const screens = walk(join(SRC, 'app'))
  .concat(walk(join(SRC, 'components')))
  .map((path) => ({
    path: path.slice(SRC.length + 1).replace(/\\/g, '/'),
    source: readFileSync(path, 'utf8'),
  }));

describe('design-system primitives', () => {
  it('are discovered from the package index', () => {
    expect(PRIMITIVES.has('Field')).toBe(true);
    expect(PRIMITIVES.has('Button')).toBe(true);
    expect(PRIMITIVES.size).toBeGreaterThan(10);
  });

  it('are not shadowed by a local component of the same name', () => {
    const shadows: string[] = [];
    for (const screen of screens) {
      for (const match of screen.source.matchAll(/^(?:export )?function ([A-Z]\w+)\(/gm)) {
        const name = match[1];
        if (!name || !PRIMITIVES.has(name)) continue;
        // An adapter that renders the real one is the intended escape hatch.
        const rendersPrimitive = new RegExp(`<Ui${name}\\b|<${name}\\s[^>]*from`).test(screen.source);
        const importsIt = new RegExp(`${name} as Ui${name}`).test(screen.source);
        if (!(rendersPrimitive && importsIt)) shadows.push(`${screen.path} :: ${name}`);
      }
    }
    expect(shadows).toEqual([]);
  });
});
