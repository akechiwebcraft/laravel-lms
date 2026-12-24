import { z } from 'zod';

/**
 * Captions / subtitles for a hosted video or audio asset (E7.3).
 *
 * Captions are a WCAG 2.2 requirement for time-based media (1.2.2), not a nice-to-have, so
 * they are a first-class record rather than a field on the asset: one row per language, each
 * backed by a WebVTT file in object storage and rendered as a `<track>` on the player.
 *
 * External (YouTube/Vimeo) videos carry their captions on the provider — we do not shadow
 * them here, and the API rejects the attempt rather than silently storing an unusable file.
 */

/** WebVTT only. SRT is deliberately excluded: browsers cannot render it in a <track>. */
export const CAPTION_CONTENT_TYPES = ['text/vtt'] as const;
export const MAX_CAPTION_BYTES = 2 * 1024 * 1024; // 2 MB — a transcript, not a media file.

/**
 * BCP-47-ish language tag: a 2–3 letter primary subtag, optional script/region subtags.
 * Deliberately permissive (we are not shipping a full registry) but tight enough that the
 * value is safe to put in a `srclang` attribute.
 */
export const languageTagSchema = z
  .string()
  .regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/, 'Use a language tag like "en", "en-IN" or "hi"')
  .max(35);

export const createCaptionSchema = z.object({
  language: languageTagSchema,
  /** What the learner picks in the player's subtitle menu, e.g. "English" or "हिन्दी". */
  label: z.string().min(1).max(80),
});
export type CreateCaptionDto = z.infer<typeof createCaptionSchema>;

export const captionSchema = z.object({
  id: z.string().uuid(),
  mediaAssetId: z.string().uuid(),
  language: z.string(),
  label: z.string(),
  createdAt: z.string(),
});
export type Caption = z.infer<typeof captionSchema>;

/**
 * A WebVTT file must begin with the "WEBVTT" magic line (spec §4.1). Checking it means a
 * mislabelled or corrupt upload fails at the door instead of becoming a silent no-op track
 * that learners see as "subtitles unavailable". A BOM is tolerated because editors add one.
 */
export function isValidWebVtt(content: string): boolean {
  const withoutBom = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  return /^WEBVTT([ \t\r\n]|$)/.test(withoutBom);
}
