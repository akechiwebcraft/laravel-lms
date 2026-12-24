import { z } from 'zod';
import { publicGalleryImageSchema } from '../common/attachment.schema';

/**
 * The public website (E21, FR-CMS-1).
 *
 * This is the only part of the product a stranger reads, which changes two things. Bodies are
 * Markdown **source**, never HTML — the same safe-subset renderer lesson content uses (E9.7),
 * because a CMS that stored markup would be a stored-XSS hole with a textarea in front of it, on
 * the one surface with no session at all. And nothing is world-readable until it is *both*
 * published and part of a site its institute has put online: two switches, because "I saved a
 * draft" and "the world may read this" are different sentences.
 */

/** URL-safe, lower-case, no leading or trailing dashes. */
export const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lower-case letters, numbers and dashes');

/**
 * Derive a slug from a title.
 *
 * Deliberately loses accents and punctuation rather than percent-encoding them: a URL a person
 * can read aloud over the phone is worth more than a faithful transliteration, and the title is
 * still the title.
 */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/g, '');
}

export const siteContentStatusSchema = z.enum(['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED']);
export type SiteContentStatus = z.infer<typeof siteContentStatusSchema>;

export const sitePostKindSchema = z.enum(['POST', 'NEWS', 'EVENT']);
export type SitePostKind = z.infer<typeof sitePostKindSchema>;

/** Long enough for a prospectus page, short enough that nobody pastes a book into a form. */
export const SITE_BODY_MAX = 50_000;

// ---- settings ----

export const siteSettingsSchema = z.object({
  isPublished: z.boolean(),
  tagline: z.string().nullable(),
  about: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
  address: z.string().nullable(),
  socialLinks: z.record(z.string()),
  seoTitle: z.string().nullable(),
  seoDesc: z.string().nullable(),
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

export const writeSiteSettingsSchema = z.object({
  isPublished: z.boolean().default(false),
  tagline: z.string().trim().max(200).nullish(),
  about: z.string().trim().max(SITE_BODY_MAX).nullish(),
  contactEmail: z.string().trim().email().nullish().or(z.literal('')),
  contactPhone: z.string().trim().max(40).nullish(),
  address: z.string().trim().max(500).nullish(),
  /**
   * Only http(s). A `javascript:` href in a footer link would be the exact injection the
   * Markdown renderer refuses, arriving through a field nobody thought of as content.
   */
  socialLinks: z.record(z.string().trim().url().startsWith('http').max(500)).default({}),
  seoTitle: z.string().trim().max(120).nullish(),
  seoDesc: z.string().trim().max(300).nullish(),
});
export type WriteSiteSettingsDto = z.infer<typeof writeSiteSettingsSchema>;

// ---- pages ----

export const sitePageSchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  status: siteContentStatusSchema,
  showInNav: z.boolean(),
  position: z.number().int(),
  seoTitle: z.string().nullable(),
  seoDesc: z.string().nullable(),
  publishedAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime(),
});
export type SitePage = z.infer<typeof sitePageSchema>;

export const sitePageListSchema = z.object({ items: z.array(sitePageSchema) });
export type SitePageList = z.infer<typeof sitePageListSchema>;

export const writeSitePageSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(1).max(200),
  body: z.string().max(SITE_BODY_MAX).nullish(),
  showInNav: z.boolean().default(true),
  position: z.number().int().min(0).max(999).default(0),
  seoTitle: z.string().trim().max(120).nullish(),
  seoDesc: z.string().trim().max(300).nullish(),
});
export type WriteSitePageDto = z.infer<typeof writeSitePageSchema>;

// ---- posts, news and events ----

export const sitePostSchema = z.object({
  id: z.string().uuid(),
  kind: sitePostKindSchema,
  slug: z.string(),
  title: z.string(),
  excerpt: z.string().nullable(),
  body: z.string().nullable(),
  tags: z.array(z.string()),
  status: siteContentStatusSchema,
  publishedAt: z.string().datetime().nullable(),
  eventAt: z.string().datetime().nullable(),
  location: z.string().nullable(),
  seoTitle: z.string().nullable(),
  seoDesc: z.string().nullable(),
  updatedAt: z.string().datetime(),
});
export type SitePost = z.infer<typeof sitePostSchema>;

export const sitePostListSchema = z.object({ items: z.array(sitePostSchema) });
export type SitePostList = z.infer<typeof sitePostListSchema>;

export const writeSitePostSchema = z
  .object({
    kind: sitePostKindSchema.default('POST'),
    slug: slugSchema,
    title: z.string().trim().min(1).max(200),
    excerpt: z.string().trim().max(400).nullish(),
    body: z.string().max(SITE_BODY_MAX).nullish(),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
    eventAt: z.string().datetime().nullish(),
    location: z.string().trim().max(200).nullish(),
    seoTitle: z.string().trim().max(120).nullish(),
    seoDesc: z.string().trim().max(300).nullish(),
  })
  .superRefine((value, ctx) => {
    // An event with no date is a blog post with a misleading label; a blog post with a date and a
    // venue is an event somebody forgot to mark as one. Both are worth refusing at the door.
    if (value.kind === 'EVENT' && !value.eventAt) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['eventAt'], message: 'An event needs a date' });
    }
    if (value.kind !== 'EVENT' && (value.eventAt || value.location)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['kind'],
        message: 'Only an event has a date and a place',
      });
    }
  });
export type WriteSitePostDto = z.infer<typeof writeSitePostSchema>;

export const publishSchema = z.object({ published: z.boolean() });
export type PublishDto = z.infer<typeof publishSchema>;

// ---- the public projection ----

/**
 * What a stranger receives. Note what is *absent*: ids, draft status, timestamps other than the
 * publication date, and the institute's internal name for anything. A public projection is
 * written as its own shape rather than derived by deleting fields from the private one, because
 * the second approach leaks the next field somebody adds.
 */
export const publicSiteNavItemSchema = z.object({ slug: z.string(), title: z.string() });

export const publicSitePageSchema = z.object({
  slug: z.string(),
  title: z.string(),
  body: z.string().nullable(),
  seoTitle: z.string().nullable(),
  seoDesc: z.string().nullable(),
  publishedAt: z.string().datetime().nullable(),
});
export type PublicSitePage = z.infer<typeof publicSitePageSchema>;

export const publicSitePostSchema = z.object({
  kind: sitePostKindSchema,
  slug: z.string(),
  title: z.string(),
  excerpt: z.string().nullable(),
  body: z.string().nullable(),
  tags: z.array(z.string()),
  publishedAt: z.string().datetime().nullable(),
  eventAt: z.string().datetime().nullable(),
  location: z.string().nullable(),
  seoTitle: z.string().nullable(),
  seoDesc: z.string().nullable(),
});
export type PublicSitePost = z.infer<typeof publicSitePostSchema>;

export const publicSiteSchema = z.object({
  institute: z.object({ slug: z.string(), name: z.string() }),
  tagline: z.string().nullable(),
  about: z.string().nullable(),
  contactEmail: z.string().nullable(),
  contactPhone: z.string().nullable(),
  address: z.string().nullable(),
  socialLinks: z.record(z.string()),
  seoTitle: z.string().nullable(),
  seoDesc: z.string().nullable(),
  nav: z.array(publicSiteNavItemSchema),
  recentPosts: z.array(publicSitePostSchema),
  upcomingEvents: z.array(publicSitePostSchema),
  /**
   * The photo gallery (FR-CMS-4). Ids and alt text only — the bytes come from a separate public
   * route, so a stranger never learns a storage key, an uploader or a file size.
   */
  gallery: z.array(publicGalleryImageSchema),
});
export type PublicSite = z.infer<typeof publicSiteSchema>;

export const publicSitePostsSchema = z.object({ items: z.array(publicSitePostSchema) });
export type PublicSitePosts = z.infer<typeof publicSitePostsSchema>;

export const sitemapEntrySchema = z.object({
  path: z.string(),
  lastModified: z.string().datetime().nullable(),
});
export const sitemapSchema = z.object({ items: z.array(sitemapEntrySchema) });
export type Sitemap = z.infer<typeof sitemapSchema>;

/**
 * Whether a piece of content is visible to the world.
 *
 * Both switches, always: the site has to be online *and* the item published. Splitting this out
 * as a function rather than repeating `status === 'PUBLISHED' && site.isPublished` at each read
 * is what stops the fourth read site forgetting one half of it.
 */
export function isPubliclyVisible(
  site: { isPublished: boolean } | null,
  item: { status: SiteContentStatus },
): boolean {
  return site?.isPublished === true && item.status === 'PUBLISHED';
}
