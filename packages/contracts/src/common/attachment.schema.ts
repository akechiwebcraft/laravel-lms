import { z } from 'zod';

/**
 * Attachments — the one file-upload path shared by every module that needs one.
 *
 * Four separate "Unbuilt" notes in the tracker (assignment file hand-ins, CRM application
 * documents, the CMS gallery, placement CVs) all said the same thing: *waits on an upload path*.
 * Media assets (E7.1) already write bytes through the storage port, but a media asset belongs to
 * a **lesson** — its whole model, permission set and lifecycle are course content. Rather than
 * bend that into a polymorphic shape, this is a second, deliberately small table with one job:
 * a file hanging off some other record.
 *
 * **The entity type is a closed enum, not a free string.** A caller-supplied table name is how a
 * polymorphic link becomes an IDOR: the service resolves each type to the record it must exist on
 * and the permission that governs it, and a type nobody has written that mapping for cannot be
 * addressed at all.
 *
 * Access is *not* uniform across types, which is why there is no single generic route. Each owning
 * module exposes its own endpoints under its own catalogued keys (a learner attaching to their own
 * hand-in is a different question from a counsellor filing a transcript), and they share only the
 * service, the table and the limits below.
 */

/** The records an attachment may hang off. Closed by construction — see the note above. */
export const attachmentEntitySchema = z.enum(['SUBMISSION', 'APPLICATION', 'SITE']);
export type AttachmentEntity = z.infer<typeof attachmentEntitySchema>;

/**
 * The accepted content types, and what we call them.
 *
 * Deliberately narrower than `ACCEPTED_MEDIA_TYPES`: an attachment is coursework, an ID document
 * or a picture for a website — not a 50 MB lecture recording. Video and audio are absent because
 * no attachment surface asks for them, and an allowlist is only as good as its smallest entry.
 */
export const ACCEPTED_ATTACHMENT_TYPES: Readonly<Record<string, 'DOCUMENT' | 'IMAGE'>> = {
  'application/pdf': 'DOCUMENT',
  'application/msword': 'DOCUMENT',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCUMENT',
  'application/vnd.ms-excel': 'DOCUMENT',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'DOCUMENT',
  'text/plain': 'DOCUMENT',
  'text/csv': 'DOCUMENT',
  'application/zip': 'DOCUMENT',
  'image/png': 'IMAGE',
  'image/jpeg': 'IMAGE',
  'image/webp': 'IMAGE',
  'image/gif': 'IMAGE',
};

export function attachmentKindFor(contentType: string): 'DOCUMENT' | 'IMAGE' | null {
  return ACCEPTED_ATTACHMENT_TYPES[contentType] ?? null;
}

export function isAcceptedAttachmentType(contentType: string): boolean {
  return contentType in ACCEPTED_ATTACHMENT_TYPES;
}

/** The `accept` attribute an upload control should advertise, derived from the allowlist. */
export const ATTACHMENT_ACCEPT_ATTRIBUTE = Object.keys(ACCEPTED_ATTACHMENT_TYPES).join(',');

/** Upper bound enforced by the API (the multer limit) and advertised to the client. */
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // 20 MB

/** How many files one record may carry. A hand-in is a piece of work, not a file share. */
export const MAX_ATTACHMENTS_PER_ENTITY = 20;

export const attachmentSchema = z.object({
  id: z.string().uuid(),
  entityType: attachmentEntitySchema,
  entityId: z.string().uuid(),
  filename: z.string(),
  contentType: z.string(),
  kind: z.enum(['DOCUMENT', 'IMAGE']),
  sizeBytes: z.number().int().nonnegative(),
  /**
   * Alt text for an image, a description for a document. Nullable everywhere except the gallery,
   * where the service requires it: an image published on a public page with no text alternative
   * fails WCAG 1.1.1, and the person who uploaded it is the only one who knows what it shows.
   */
  caption: z.string().nullable(),
  uploadedAt: z.string(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

export const attachmentListSchema = z.object({ items: z.array(attachmentSchema) });
export type AttachmentList = z.infer<typeof attachmentListSchema>;

/** The caption is the only editable field: everything else is a fact about the upload. */
export const updateAttachmentSchema = z.object({
  caption: z.string().max(300).nullish(),
});
export type UpdateAttachmentDto = z.infer<typeof updateAttachmentSchema>;

/**
 * A gallery image as the public site sees it. No storage key, no uploader, no size — a stranger
 * gets the picture and its alt text and nothing about how it got there.
 */
export const publicGalleryImageSchema = z.object({
  id: z.string().uuid(),
  caption: z.string(),
});
export type PublicGalleryImage = z.infer<typeof publicGalleryImageSchema>;
