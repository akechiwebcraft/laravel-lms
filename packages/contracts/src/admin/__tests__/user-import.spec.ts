import { describe, expect, it } from 'vitest';
import { parseUserImportCsv, usersToCsv } from '../admin.schema';
import { csvField, toCsv } from '../../common/csv';

/**
 * The import parser (E2).
 *
 * Pure, so the row rules are testable without a database — and they are the part that decides
 * whether an operator's 400-line spreadsheet is usable or a mystery. The rule these specs pin is
 * the one that matters: **the file's presentation is forgiven, its shape is not, and no single bad
 * row costs the others.**
 */
describe('parseUserImportCsv', () => {
  it('reads a headerless file as email,role', () => {
    const { rows, errors } = parseUserImportCsv('ana@example.com,teacher\nbo@example.com,student');
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { line: 1, email: 'ana@example.com', roleKey: 'teacher' },
      { line: 2, email: 'bo@example.com', roleKey: 'student' },
    ]);
  });

  it('honours a header row, including reversed column order', () => {
    // Without header detection this file imports every role as an email address and every
    // address as a role — silently, and for the whole file.
    const { rows, errors } = parseUserImportCsv('Role,Email\nteacher,ana@example.com');
    expect(errors).toEqual([]);
    expect(rows).toEqual([{ line: 2, email: 'ana@example.com', roleKey: 'teacher' }]);
  });

  it('forgives what a spreadsheet export actually looks like', () => {
    const { rows, errors } = parseUserImportCsv(
      'email,role\r\n  ANA@Example.com , teacher \r\n\r\n"bo@example.com","student"\r\n',
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      // Lower-cased, because an email address is not case-sensitive and a duplicate check that
      // thinks otherwise lets the same person in twice.
      { line: 2, email: 'ana@example.com', roleKey: 'teacher' },
      { line: 4, email: 'bo@example.com', roleKey: 'student' },
    ]);
  });

  it('reports a bad row by line number and keeps the good ones', () => {
    const { rows, errors } = parseUserImportCsv(
      'ana@example.com,teacher\nnot-an-email,student\nbo@example.com,student',
    );
    expect(rows.map((r) => r.email)).toEqual(['ana@example.com', 'bo@example.com']);
    expect(errors).toEqual([{ line: 2, email: 'not-an-email', reason: 'That is not a valid email address' }]);
  });

  it('names a missing role rather than importing with a blank one', () => {
    const { rows, errors } = parseUserImportCsv('ana@example.com,');
    expect(rows).toEqual([]);
    expect(errors[0]).toMatchObject({ line: 1, reason: 'No role in this row' });
  });

  it('reports a duplicate inside the file instead of silently collapsing it', () => {
    // The operator probably meant two different roles for the same person; picking one for them
    // would be a guess they never get told about.
    const { rows, errors } = parseUserImportCsv('ana@example.com,teacher\nANA@example.com,student');
    expect(rows).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 2, reason: 'This email appears earlier in the file' });
  });

  it('treats an empty file as empty rather than throwing', () => {
    expect(parseUserImportCsv('')).toEqual({ rows: [], errors: [] });
    expect(parseUserImportCsv('\n\n  \n')).toEqual({ rows: [], errors: [] });
  });
});

describe('csv writing', () => {
  it('quotes only what needs quoting, and doubles inner quotes', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('has,comma')).toBe('"has,comma"');
    expect(csvField('has "quotes"')).toBe('"has ""quotes"""');
    expect(csvField('has\nnewline')).toBe('"has\nnewline"');
  });

  it('writes CRLF rows with a trailing newline', () => {
    expect(toCsv(['a', 'b'], [['1', '2']])).toBe('a,b\r\n1,2\r\n');
  });

  it('round-trips a name containing a comma — the case a second CSV implementation gets wrong', () => {
    const csv = usersToCsv([
      { name: 'Rao, Anita', email: 'a@b.c', status: 'ACTIVE', joinedAt: '2026-07-26' },
    ]);
    expect(csv).toContain('"Rao, Anita"');
    // Header + one row + trailing newline.
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(2);
  });
});
