import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `'use client'` must be the first statement in the file.
 *
 * React only treats it as a directive when nothing executable precedes it. Put one `import` above
 * it and it becomes an ordinary string expression: the file silently reverts to a server
 * component, and every `useState` in it fails at render time — or, worse, the module is evaluated
 * on the server and the failure surfaces somewhere else entirely.
 *
 * This exists because a script of mine inserted an import above the directive in `paper-client`
 * while wiring per-field errors. **`tsc` passed.** ESLint passed. Nothing about the file looked
 * wrong; the only reason it was caught was reading the top of the file for an unrelated reason.
 * That combination — invisible to every existing gate, breaks at runtime — is exactly what a
 * source-scanning test is for.
 */

const SRC = join(__dirname, '..', '..');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx?$/.test(path) ? [path] : [];
  });
}

/** The first thing the file actually does, ignoring comments and blank lines. */
function firstStatement(source: string): string | undefined {
  let inBlockComment = false;
  for (const raw of source.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (inBlockComment) {
      if (line.includes('*/')) inBlockComment = false;
      continue;
    }
    if (line.startsWith('/*')) {
      if (!line.includes('*/')) inBlockComment = true;
      continue;
    }
    if (line.startsWith('//')) continue;
    return line;
  }
  return undefined;
}

const files = walk(SRC).map((path) => ({
  path: path.slice(SRC.length + 1).replace(/\\/g, '/'),
  source: readFileSync(path, 'utf8'),
}));

describe("'use client'", () => {
  it('is the first statement wherever it appears', () => {
    const misplaced = files
      .filter((file) => /^\s*'use client';/m.test(file.source))
      .filter((file) => firstStatement(file.source) !== "'use client';")
      .map((file) => `${file.path} → starts with: ${firstStatement(file.source)}`);

    expect(misplaced).toEqual([]);
  });

  it('is present on every file using client-only React state', () => {
    // The other half: a hook in a file with no directive is the same bug from the other side.
    // Server components legitimately import types and server helpers, so the tell is a hook call.
    const missing = files
      .filter((file) => /\buse(State|Effect|Ref|Transition|Callback|Reducer)\(/.test(file.source))
      .filter((file) => !/^\s*'use client';/m.test(file.source))
      .map((file) => file.path);

    expect(missing).toEqual([]);
  });
});
