import { describe, expect, it } from 'vitest';
import { type NoteExportRow, noteExportFormatSchema, notesToCsv, notesToMarkdown } from './note.schema';

const rows: NoteExportRow[] = [
  {
    lessonTitle: 'Intro',
    timestampSeconds: 42,
    body: 'Rayleigh scattering',
    createdAt: '2026-07-24T10:00:00.000Z',
  },
  {
    lessonTitle: 'Intro',
    timestampSeconds: null,
    body: 'No timestamp here',
    createdAt: '2026-07-24T11:00:00.000Z',
  },
  {
    lessonTitle: 'Deep dive',
    timestampSeconds: 3661,
    body: 'Comma, and "quote"\nand newline',
    createdAt: '2026-07-25T09:00:00.000Z',
  },
];

describe('noteExportFormatSchema', () => {
  it('defaults to csv and rejects unknown formats', () => {
    expect(noteExportFormatSchema.parse(undefined)).toBe('csv');
    expect(noteExportFormatSchema.parse('md')).toBe('md');
    expect(noteExportFormatSchema.safeParse('pdf').success).toBe(false);
  });
});

describe('notesToCsv', () => {
  const csv = notesToCsv(rows);

  it('starts with a header row', () => {
    expect(csv.split('\r\n')[0]).toBe('Lesson,Timestamp,Note,Created');
  });

  it('formats the timestamp and leaves it blank when null', () => {
    const lines = csv.split('\r\n');
    expect(lines[1]).toContain('0:42');
    expect(lines[2]).toBe('Intro,,No timestamp here,2026-07-24'); // blank timestamp column
  });

  it('renders an hour-long timestamp as H:MM:SS', () => {
    expect(csv).toContain('1:01:01');
  });

  it('escapes commas, quotes and newlines per RFC 4180', () => {
    // The tricky field becomes one quoted field with doubled inner quotes.
    expect(csv).toContain('"Comma, and ""quote""\nand newline"');
  });

  it('ends every record with CRLF', () => {
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

describe('notesToMarkdown', () => {
  const md = notesToMarkdown(rows, 'Physics 101');

  it('titles the document with the course', () => {
    expect(md.startsWith('# Physics 101')).toBe(true);
  });

  it('groups notes under a heading per lesson, once each', () => {
    expect(md.match(/## Intro/g)).toHaveLength(1);
    expect(md).toContain('## Deep dive');
  });

  it('prefixes an anchored note with its timecode and omits it when null', () => {
    expect(md).toContain('- **[0:42]** Rayleigh scattering');
    expect(md).toContain('- No timestamp here');
  });
});
