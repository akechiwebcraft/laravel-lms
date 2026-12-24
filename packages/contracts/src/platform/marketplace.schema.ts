import { z } from 'zod';

/**
 * The course marketplace (E28).
 *
 * One institute offers a course; another takes a copy. Three decisions bound it, and each is a
 * refusal to build something that would be dishonest at this stage.
 *
 *  - **Free only.** There is no cross-tenant settlement in this product, so a price would be a
 *    number nobody could pay. When money exists, it goes through the finance module, not here.
 *  - **A copy, not a link.** The importing institute owns what it takes: it can edit, publish and
 *    keep it after the publisher withdraws the listing. A live link across a tenant boundary
 *    would make one institute's edit change another institute's published course.
 *  - **A listing is not a window.** It carries what the publisher wrote here — title, summary,
 *    level, a lesson count — and nothing else about the source course.
 */

export const listingStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'WITHDRAWN']);
export type ListingStatus = z.infer<typeof listingStatusSchema>;

export const marketplaceListingSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  summary: z.string().nullable(),
  publisherName: z.string(),
  level: z.string(),
  language: z.string(),
  lessonCount: z.number().int().nonnegative(),
  status: listingStatusSchema,
  publishedAt: z.string().datetime().nullable(),
  /** True when this listing is the reader's own institute's. They publish it; they do not take it. */
  isMine: z.boolean(),
});
export type MarketplaceListing = z.infer<typeof marketplaceListingSchema>;

export const marketplaceListingListSchema = z.object({ items: z.array(marketplaceListingSchema) });
export type MarketplaceListingList = z.infer<typeof marketplaceListingListSchema>;

export const publishListingSchema = z.object({
  courseId: z.string().uuid(),
  title: z.string().trim().min(3).max(160),
  summary: z.string().trim().max(500).nullish(),
});
export type PublishListingDto = z.infer<typeof publishListingSchema>;

export const importStatusSchema = z.enum(['PENDING', 'RUNNING', 'DONE', 'FAILED']);
export type ImportStatus = z.infer<typeof importStatusSchema>;

export const marketplaceImportSchema = z.object({
  id: z.string().uuid(),
  listingId: z.string().uuid(),
  listingTitle: z.string(),
  status: importStatusSchema,
  courseId: z.string().uuid().nullable(),
  error: z.string().nullable(),
  createdAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
});
export type MarketplaceImport = z.infer<typeof marketplaceImportSchema>;

export const marketplaceImportListSchema = z.object({ items: z.array(marketplaceImportSchema) });
export type MarketplaceImportList = z.infer<typeof marketplaceImportListSchema>;
