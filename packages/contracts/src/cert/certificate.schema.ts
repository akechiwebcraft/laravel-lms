import { z } from 'zod';

/**
 * Certificates (E17) — issued on completion, verifiable by anyone holding the code.
 *
 * **A certificate is a claim about a fact, so the fact is checked at issue time**: the learner's
 * enrolment must be COMPLETED. Issuing one for an unfinished course would make every certificate
 * this system produces worth less.
 *
 * **Verification is public and deliberately thin.** Anyone with the code sees what was certified —
 * the course, the recipient's name, the date, and whether it is still valid. Nothing else: an
 * email address or a mark would turn a shareable link into a data leak, and an employer checking
 * a certificate needs neither.
 *
 * docs/02-SRS.md describes a visual designer and a PDF. What ships here is the template *text* —
 * a title and a body with placeholders — rendered as a page. A drag-and-drop designer and a PDF
 * pipeline are their own slice; a dropdown that promised a PDF and produced HTML would be the
 * fabricated capability rule 16 forbids.
 */

export const CERTIFICATE_CODE_LENGTH = 12;

/** Placeholders a template body may use. Anything else is left as written. */
export const CERTIFICATE_PLACEHOLDERS = ['{{learner}}', '{{course}}', '{{date}}', '{{code}}'] as const;

export const createCertificateTemplateSchema = z.object({
  name: z.string().min(3).max(160),
  /** The heading on the certificate itself, e.g. "Certificate of Completion". */
  title: z.string().min(3).max(200),
  /** The sentence beneath it. Supports the placeholders above; plain text, never HTML. */
  body: z.string().min(10).max(2_000),
  /** Who signs it, as printed. */
  signatoryName: z.string().max(160).nullish(),
  signatoryTitle: z.string().max(160).nullish(),
});

export const updateCertificateTemplateSchema = createCertificateTemplateSchema.partial();

export const issueCertificateSchema = z.object({
  courseId: z.string().uuid(),
  userId: z.string().uuid(),
  templateId: z.string().uuid(),
});

export const revokeCertificateSchema = z.object({
  reason: z.string().min(3).max(500),
});

export const certificateTemplateSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  title: z.string(),
  body: z.string(),
  signatoryName: z.string().nullable(),
  signatoryTitle: z.string().nullable(),
  issuedCount: z.number().int(),
  createdAt: z.string().datetime(),
});

export const certificateSchema = z.object({
  id: z.string().uuid(),
  /** The public code. Short enough to read aloud, long enough not to be guessed. */
  code: z.string(),
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  userId: z.string().uuid(),
  learnerName: z.string(),
  issuedAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
  revokedReason: z.string().nullable(),
  /** The rendered lines, placeholders already filled in. */
  title: z.string(),
  body: z.string(),
  signatoryName: z.string().nullable(),
  signatoryTitle: z.string().nullable(),
});

export const certificateListSchema = z.object({ items: z.array(certificateSchema) });

/** What a stranger with the code is told. Deliberately less than the certificate itself. */
export const certificateVerificationSchema = z.object({
  code: z.string(),
  valid: z.boolean(),
  learnerName: z.string().nullable(),
  courseTitle: z.string().nullable(),
  issuedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  /** Present only when it is not valid, so the page can say why rather than just "no". */
  reason: z.string().nullable(),
});

export type CertificateTemplate = z.infer<typeof certificateTemplateSchema>;
export type Certificate = z.infer<typeof certificateSchema>;
export type CertificateList = z.infer<typeof certificateListSchema>;
export type CertificateVerification = z.infer<typeof certificateVerificationSchema>;
export type CreateCertificateTemplateDto = z.infer<typeof createCertificateTemplateSchema>;
export type UpdateCertificateTemplateDto = z.infer<typeof updateCertificateTemplateSchema>;
export type IssueCertificateDto = z.infer<typeof issueCertificateSchema>;
export type RevokeCertificateDto = z.infer<typeof revokeCertificateSchema>;

/**
 * Fill the placeholders. Shared so the preview a teacher sees while editing a template is
 * produced by the same function that renders the issued certificate — a preview that renders
 * differently is worse than no preview.
 *
 * Values are inserted as text. The renderer never emits HTML, so a name containing markup is
 * displayed, not executed — the same rule the lesson-content renderer follows.
 */
export function renderCertificateText(
  template: string,
  values: { learner: string; course: string; date: string; code: string },
): string {
  return template
    .replaceAll('{{learner}}', values.learner)
    .replaceAll('{{course}}', values.course)
    .replaceAll('{{date}}', values.date)
    .replaceAll('{{code}}', values.code);
}

/**
 * Is this code well-formed? Checked before touching the database so a verification page cannot be
 * used to hammer it with nonsense, and so an obviously wrong code gets an immediate answer.
 */
export function isCertificateCode(value: string): boolean {
  return new RegExp(`^[A-Z0-9]{${CERTIFICATE_CODE_LENGTH}}$`).test(value);
}
