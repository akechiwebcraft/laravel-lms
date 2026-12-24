import { describe, it, expect } from 'vitest';
import {
  createCertificateTemplateSchema,
  isCertificateCode,
  renderCertificateText,
} from './certificate.schema';

/**
 * The rendering is shared between the preview and the issued certificate, so it is pinned here:
 * a preview that renders differently from the real thing is worse than no preview at all.
 */

const values = { learner: 'Sana Khan', course: 'Algebra I', date: '1 August 2026', code: 'ABC123XYZ456' };

describe('renderCertificateText', () => {
  it('fills every placeholder, including repeats', () => {
    const rendered = renderCertificateText(
      'This certifies that {{learner}} completed {{course}} on {{date}}. Verify: {{code}} ({{code}})',
      values,
    );
    expect(rendered).toBe(
      'This certifies that Sana Khan completed Algebra I on 1 August 2026. Verify: ABC123XYZ456 (ABC123XYZ456)',
    );
  });

  it('leaves unknown placeholders exactly as written rather than blanking them', () => {
    // Silently deleting an unrecognised token would print a certificate with a hole in it.
    expect(renderCertificateText('Hello {{nobody}}', values)).toBe('Hello {{nobody}}');
  });

  it('inserts values as text — markup in a name is printed, not executed', () => {
    const rendered = renderCertificateText('{{learner}}', { ...values, learner: '<script>x</script>' });
    expect(rendered).toBe('<script>x</script>');
  });
});

describe('isCertificateCode', () => {
  it('accepts the code shape it issues', () => {
    expect(isCertificateCode('ABC123XYZ456')).toBe(true);
  });

  it('rejects anything else, before the database is touched', () => {
    expect(isCertificateCode('abc123xyz456')).toBe(false);
    expect(isCertificateCode('ABC123')).toBe(false);
    expect(isCertificateCode("' OR 1=1 --")).toBe(false);
  });
});

describe('createCertificateTemplateSchema', () => {
  const base = {
    name: 'Completion',
    title: 'Certificate of Completion',
    body: 'This certifies that {{learner}}…',
  };

  it('accepts a template with a real body', () => {
    expect(createCertificateTemplateSchema.safeParse(base).success).toBe(true);
  });

  it('refuses an empty-ish body — a certificate has to say something', () => {
    expect(createCertificateTemplateSchema.safeParse({ ...base, body: 'hi' }).success).toBe(false);
  });
});
