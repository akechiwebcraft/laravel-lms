import { z } from 'zod';
import { csvField } from '../common/csv';

/**
 * Learner notes (E9.3) — personal, timestamped notes a student takes against a lesson while
 * learning (FR-LRN-3, US-STU-2). Notes belong to the learner's *enrolment*, so they are private
 * to that learner and disappear if the enrolment is removed. `timestampSeconds` anchors a note
 * to a position in the lesson's video (null for a note with no position); the player seeks there
 * on click.
 */

/** Max length keeps a note a note, not a document — the rich-text editor is a later slice. */
export const NOTE_MAX_LENGTH = 5000;

export const createNoteSchema = z.object({
  body: z.string().trim().min(1, 'Write something first').max(NOTE_MAX_LENGTH),
  timestampSeconds: z.number().int().nonnegative().max(86_400).nullish(),
});
export type CreateNoteDto = z.infer<typeof createNoteSchema>;

export const updateNoteSchema = z
  .object({
    body: z.string().trim().min(1).max(NOTE_MAX_LENGTH),
    timestampSeconds: z.number().int().nonnegative().max(86_400).nullable(),
  })
  .partial()
  .refine((o) => Object.keys(o).length > 0, 'Provide at least one field to change');
export type UpdateNoteDto = z.infer<typeof updateNoteSchema>;

export const noteSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid(),
  body: z.string(),
  timestampSeconds: z.number().int().nonnegative().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;

/** Format a whole-second offset as H:MM:SS or M:SS for display next to a note. */
export function formatTimestamp(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes);
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Notes export (E9.6) — a learner downloads their own notes for a whole course as a file. CSV opens
 * in any spreadsheet; Markdown is a readable study document. The formatters are pure so they are
 * unit-tested here and the API service stays thin; the API is the only caller (the browser just
 * downloads the streamed file).
 */
export const noteExportFormatValues = ['csv', 'md'] as const;
export const noteExportFormatSchema = z.enum(noteExportFormatValues).default('csv');
export type NoteExportFormat = (typeof noteExportFormatValues)[number];

/** One row for an export: a note plus the lesson it belongs to, already in course order. */
export interface NoteExportRow {
  lessonTitle: string;
  timestampSeconds: number | null;
  body: string;
  createdAt: string;
}

// `csvField` used to be defined here. It now lives in `common/csv.ts` because the audit export
// (E4) needed the same quoting, and two independent implementations of RFC 4180 is how one of
// them ends up not escaping embedded quotes.

export function notesToCsv(rows: NoteExportRow[]): string {
  const header = ['Lesson', 'Timestamp', 'Note', 'Created'];
  const lines = [header.join(',')];
  for (const r of rows) {
    lines.push(
      [
        csvField(r.lessonTitle),
        r.timestampSeconds === null ? '' : formatTimestamp(r.timestampSeconds),
        csvField(r.body),
        r.createdAt.slice(0, 10),
      ].join(','),
    );
  }
  // CRLF terminators — the format spreadsheets expect, and a trailing newline for POSIX tools.
  return lines.join('\r\n') + '\r\n';
}

export function notesToMarkdown(rows: NoteExportRow[], courseTitle: string): string {
  const out = [`# ${courseTitle}`, '', '_My notes_', ''];
  let currentLesson: string | null = null;
  for (const r of rows) {
    if (r.lessonTitle !== currentLesson) {
      currentLesson = r.lessonTitle;
      out.push(`## ${r.lessonTitle}`, '');
    }
    const stamp = r.timestampSeconds === null ? '' : `**[${formatTimestamp(r.timestampSeconds)}]** `;
    out.push(`- ${stamp}${r.body}`);
  }
  out.push('');
  return out.join('\n');
}
