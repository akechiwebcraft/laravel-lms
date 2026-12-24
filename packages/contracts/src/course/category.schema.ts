import { z } from 'zod';

/**
 * Course categories — the top level of the catalog taxonomy (E6.4). A course belongs to
 * at most one category; categories are per-tenant and ordered by `position`.
 */

export const createCategorySchema = z.object({
  name: z.string().min(1, 'Give the category a name').max(120),
  description: z.string().max(500).nullish(),
});

export const updateCategorySchema = createCategorySchema.partial();

export const categorySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  position: z.number().int(),
  /** Live courses in this category — shown in the admin list, computed server-side. */
  courseCount: z.number().int(),
});

export type Category = z.infer<typeof categorySchema>;
export type CreateCategoryDto = z.infer<typeof createCategorySchema>;
export type UpdateCategoryDto = z.infer<typeof updateCategorySchema>;
