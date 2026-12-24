import { describe, it, expect } from 'vitest';
import {
  isPubliclyVisible,
  slugify,
  slugSchema,
  writeSitePostSchema,
  writeSiteSettingsSchema,
} from './site.schema';

describe('slugs', () => {
  it('makes a URL a person can read aloud', () => {
    expect(slugify('About the Institute')).toBe('about-the-institute');
    expect(slugify('Admissions — 2026/27!')).toBe('admissions-2026-27');
    expect(slugify('  Résumé  ')).toBe('resume');
  });

  it('never leaves a leading or trailing dash, however the title ends', () => {
    expect(slugify('!!!')).toBe('');
    expect(slugify('Hello --- ')).toBe('hello');
  });

  it('refuses a slug that is not one', () => {
    expect(slugSchema.safeParse('About Us').success).toBe(false);
    expect(slugSchema.safeParse('about-us').success).toBe(true);
    expect(slugSchema.safeParse('-about').success).toBe(false);
  });
});

describe('public visibility', () => {
  it('needs both switches — a published page on an offline site is not public', () => {
    expect(isPubliclyVisible({ isPublished: true }, { status: 'PUBLISHED' })).toBe(true);
    expect(isPubliclyVisible({ isPublished: false }, { status: 'PUBLISHED' })).toBe(false);
    expect(isPubliclyVisible({ isPublished: true }, { status: 'DRAFT' })).toBe(false);
    expect(isPubliclyVisible(null, { status: 'PUBLISHED' })).toBe(false);
  });
});

describe('posts, news and events', () => {
  const base = { slug: 'open-day', title: 'Open day' };

  it('refuses an event with no date', () => {
    expect(writeSitePostSchema.safeParse({ ...base, kind: 'EVENT' }).success).toBe(false);
    expect(
      writeSitePostSchema.safeParse({ ...base, kind: 'EVENT', eventAt: '2026-08-01T09:00:00.000Z' }).success,
    ).toBe(true);
  });

  it('refuses a date and a place on something that is not an event', () => {
    const result = writeSitePostSchema.safeParse({
      ...base,
      kind: 'NEWS',
      eventAt: '2026-08-01T09:00:00.000Z',
    });
    expect(result.success).toBe(false);
  });
});

describe('site settings', () => {
  it('refuses a social link that is not an http(s) URL', () => {
    const bad = writeSiteSettingsSchema.safeParse({
      isPublished: true,
      // The injection the Markdown renderer refuses, arriving through a field nobody calls content.
      socialLinks: { x: 'javascript:alert(1)' },
    });
    expect(bad.success).toBe(false);

    const good = writeSiteSettingsSchema.safeParse({
      isPublished: true,
      socialLinks: { x: 'https://example.com/institute' },
    });
    expect(good.success).toBe(true);
  });
});
