import { describe, it, expect } from 'vitest';
import { parseInline, parseMarkdown, type Block } from './markdown';

/**
 * The parser is the security boundary for lesson content (E9.7): it never emits HTML, so what
 * it *does* emit is the whole attack surface. These tests pin both halves — that the subset a
 * teacher relies on is understood, and that hostile source produces text rather than anything
 * navigable or executable.
 */

const text = (b: Block) => JSON.stringify(b);

describe('parseMarkdown blocks', () => {
  it('reads headings, paragraphs and separates them on blank lines', () => {
    const blocks = parseMarkdown('# Title\n\nFirst para.\nStill first.\n\nSecond para.');
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(blocks[0]).toMatchObject({ type: 'heading', level: 1 });
    // Consecutive non-blank lines are one paragraph, as Markdown readers expect.
    expect(text(blocks[1]!)).toContain('First para. Still first.');
  });

  it('groups consecutive bullets and numbers into one list each', () => {
    const blocks = parseMarkdown('- one\n- two\n\n1. first\n2. second');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({ type: 'list', ordered: false });
    expect(blocks[1]).toMatchObject({ type: 'list', ordered: true });
    expect((blocks[0] as { items: unknown[] }).items).toHaveLength(2);
  });

  it('treats a fenced block as literal, including Markdown inside it', () => {
    const blocks = parseMarkdown('```\n# not a heading\n**not bold**\n```');
    expect(blocks).toEqual([{ type: 'code', value: '# not a heading\n**not bold**' }]);
  });

  it('runs an unclosed fence to the end rather than losing the rest of the document', () => {
    const blocks = parseMarkdown('```\nstill code\nand more');
    expect(blocks).toEqual([{ type: 'code', value: 'still code\nand more' }]);
  });

  it('stops at six heading levels and keeps unsupported syntax as visible text', () => {
    expect(parseMarkdown('###### six')[0]).toMatchObject({ type: 'heading', level: 6 });
    // Seven hashes is not a heading (as in CommonMark) — it reads as the characters typed.
    const seven = parseMarkdown('####### deep');
    expect(seven[0]?.type).toBe('paragraph');
    expect(text(seven[0]!)).toContain('####### deep');
    // A table is not in the subset — an author must still see what they typed.
    const table = parseMarkdown('| a | b |');
    expect(table[0]?.type).toBe('paragraph');
    expect(text(table[0]!)).toContain('| a | b |');
  });

  it('is total: empty and whitespace-only source yield no blocks, never a throw', () => {
    expect(parseMarkdown('')).toEqual([]);
    expect(parseMarkdown('\n\n   \n')).toEqual([]);
  });
});

describe('parseInline safety', () => {
  it('parses bold, italic and code spans', () => {
    expect(parseInline('a **b** c *d* e `f`').map((n) => n.type)).toEqual([
      'text',
      'strong',
      'text',
      'em',
      'text',
      'code',
    ]);
  });

  it('keeps http, https, mailto and in-app links', () => {
    for (const href of ['https://example.com', 'http://example.com', 'mailto:a@b.com', '/learn/courses/1']) {
      expect(parseInline(`[go](${href})`)[0]).toMatchObject({ type: 'link', href });
    }
  });

  it('refuses an unsafe scheme — the words survive, the navigation does not', () => {
    for (const hostile of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'data:text/html;base64,PHN2Zz4=',
      '//evil.example',
    ]) {
      const nodes = parseInline(`[click me](${hostile})`);
      // The property that matters: no link node is produced, whatever the parse leaves behind.
      expect(nodes.some((n) => n.type === 'link')).toBe(false);
      expect(nodes.map((n) => (n.type === 'text' ? n.value : '')).join('')).toContain('click me');
    }
  });

  it('leaves raw HTML as literal text — there is no markup path at all', () => {
    const nodes = parseInline('<script>alert(1)</script>');
    expect(nodes).toEqual([{ type: 'text', value: '<script>alert(1)</script>' }]);
    // And inside a block, it stays a paragraph of characters rather than a node.
    expect(text(parseMarkdown('<img src=x onerror=alert(1)>')[0]!)).toContain('<img src=x onerror=alert(1)>');
  });
});
