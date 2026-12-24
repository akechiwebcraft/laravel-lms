import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * A deliberately small Markdown subset, rendered as React elements (E9.7).
 *
 * **Why not a Markdown library.** Lesson content is authored by teachers and, increasingly,
 * suggested by a model — untrusted text either way. Every general Markdown pipeline ends in
 * `dangerouslySetInnerHTML` and therefore in a sanitiser, and a sanitiser is a denylist you
 * must keep winning. This renderer never produces an HTML string: it parses source into a
 * small block/inline tree and returns React elements, so text is escaped by React itself and
 * raw HTML in the source is displayed as the literal characters an author typed. There is no
 * injection surface to sanitise, and no new runtime dependency (CLAUDE.md rule 13).
 *
 * **The subset** — chosen to cover a lesson reading and nothing more:
 *   `# … ######` headings · paragraphs · `- ` / `* ` bullet lists · `1. ` ordered lists ·
 *   `> ` block quotes · ``` fenced code · `**bold**` · `*italic*` · `` `code` `` ·
 *   `[text](url)` links, restricted to http/https/mailto.
 *
 * Anything else is shown as plain text rather than silently dropped: a teacher who types a
 * table should see their table's characters, not lose their work to a parser that ignored it.
 */

// ---- Inline ----

type Inline =
  | { type: 'text'; value: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; value: string }
  | { type: 'link'; href: string; children: Inline[] };

/**
 * Only these schemes may become an href. `javascript:` (and its whitespace/case variants) is
 * the classic Markdown XSS, and an allowlist is the only defence that does not rely on
 * out-guessing the attacker. A rejected link degrades to its text — the reader still sees the
 * words, just not a clickable one.
 */
const SAFE_SCHEME = /^(https?:\/\/|mailto:)/i;

function safeHref(raw: string): string | null {
  const href = raw.trim();
  // A relative in-app path is fine; anything with a scheme must be on the allowlist.
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  return SAFE_SCHEME.test(href) ? href : null;
}

const INLINE_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]*\]\([^)\s]*\))/;

export function parseInline(source: string): Inline[] {
  if (!source) return [];
  const parts = source.split(INLINE_PATTERN).filter((p) => p !== '');
  return parts.map((part): Inline => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return { type: 'strong', children: parseInline(part.slice(2, -2)) };
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return { type: 'em', children: parseInline(part.slice(1, -1)) };
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return { type: 'code', value: part.slice(1, -1) };
    }
    const link = /^\[([^\]]*)\]\(([^)\s]*)\)$/.exec(part);
    if (link) {
      const href = safeHref(link[2] ?? '');
      const text = link[1] ?? '';
      // An unsafe scheme is not a link. Keep the words, drop the navigation.
      return href ? { type: 'link', href, children: parseInline(text) } : { type: 'text', value: text };
    }
    return { type: 'text', value: part };
  });
}

// ---- Blocks ----

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'quote'; content: Inline[] }
  | { type: 'code'; value: string };

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const QUOTE = /^>\s?(.*)$/;

/** Parse Markdown source into blocks. Pure and total — every input yields a (possibly empty) tree. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) });
      paragraph = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';

    if (line.trim() === '') {
      flushParagraph();
      continue;
    }

    // Fenced code: everything until the closing fence is literal, including Markdown syntax.
    // An unclosed fence runs to the end of the document rather than throwing away the rest.
    if (line.trimStart().startsWith('```')) {
      flushParagraph();
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```')) {
        code.push(lines[i] ?? '');
        i += 1;
      }
      blocks.push({ type: 'code', value: code.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      flushParagraph();
      blocks.push({
        type: 'heading',
        level: Math.min(heading[1]?.length ?? 1, 6) as 1 | 2 | 3 | 4 | 5 | 6,
        content: parseInline(heading[2] ?? ''),
      });
      continue;
    }

    const bullet = BULLET.exec(line);
    const ordered = bullet ? null : ORDERED.exec(line);
    if (bullet || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      const items: Inline[][] = [];
      let cursor = i;
      while (cursor < lines.length) {
        const current = lines[cursor] ?? '';
        const match = isOrdered ? ORDERED.exec(current) : BULLET.exec(current);
        if (!match) break;
        items.push(parseInline(match[1] ?? ''));
        cursor += 1;
      }
      blocks.push({ type: 'list', ordered: isOrdered, items });
      i = cursor - 1;
      continue;
    }

    const quote = QUOTE.exec(line);
    if (quote) {
      flushParagraph();
      blocks.push({ type: 'quote', content: parseInline(quote[1] ?? '') });
      continue;
    }

    paragraph.push(line.trim());
  }
  flushParagraph();

  return blocks;
}

// ---- Rendering ----

function renderInline(nodes: Inline[], keyPrefix: string): ReactNode {
  return nodes.map((node, i) => {
    const key = `${keyPrefix}-${i}`;
    switch (node.type) {
      case 'strong':
        return <strong key={key}>{renderInline(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInline(node.children, key)}</em>;
      case 'code':
        return (
          <code key={key} className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[0.9em]">
            {node.value}
          </code>
        );
      case 'link':
        return (
          // External content: never let a linked page reach back through window.opener.
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand underline underline-offset-2"
          >
            {renderInline(node.children, key)}
          </a>
        );
      default:
        return <span key={key}>{node.value}</span>;
    }
  });
}

const HEADING_CLASS: Record<number, string> = {
  1: 'text-lg font-semibold',
  2: 'text-base font-semibold',
  3: 'text-sm font-semibold',
  4: 'text-sm font-semibold',
  5: 'text-sm font-medium',
  6: 'text-sm font-medium',
};

export interface MarkdownProps {
  source: string;
  className?: string;
}

/**
 * Render Markdown source. Headings start at `<h3>` in the DOM regardless of `#` depth beyond
 * the first level, because this content is nested inside a page that already owns `<h1>`/`<h2>` —
 * an author's `#` must not break the page's heading order (WCAG 2.2, 1.3.1).
 */
export function Markdown({ source, className }: MarkdownProps) {
  const blocks = parseMarkdown(source);

  return (
    <div className={cn('space-y-2 text-sm leading-relaxed text-fg', className)}>
      {blocks.map((block, i) => {
        const key = `b${i}`;
        switch (block.type) {
          case 'heading': {
            // #→h3, ##→h4, … capped at h6: nested content never outranks its container.
            const Tag = `h${Math.min(block.level + 2, 6)}` as 'h3' | 'h4' | 'h5' | 'h6';
            return (
              <Tag key={key} className={cn('mt-3 text-fg', HEADING_CLASS[block.level])}>
                {renderInline(block.content, key)}
              </Tag>
            );
          }
          case 'list':
            return block.ordered ? (
              <ol key={key} className="list-decimal space-y-0.5 ps-5">
                {block.items.map((item, j) => (
                  <li key={`${key}-${j}`}>{renderInline(item, `${key}-${j}`)}</li>
                ))}
              </ol>
            ) : (
              <ul key={key} className="list-disc space-y-0.5 ps-5">
                {block.items.map((item, j) => (
                  <li key={`${key}-${j}`}>{renderInline(item, `${key}-${j}`)}</li>
                ))}
              </ul>
            );
          case 'quote':
            return (
              <blockquote key={key} className="border-s-2 border-border ps-3 text-fg-muted">
                {renderInline(block.content, key)}
              </blockquote>
            );
          case 'code':
            return (
              <pre
                key={key}
                className="overflow-x-auto rounded-md bg-surface-muted p-2 font-mono text-xs text-fg"
              >
                <code>{block.value}</code>
              </pre>
            );
          default:
            return <p key={key}>{renderInline(block.content, key)}</p>;
        }
      })}
    </div>
  );
}
