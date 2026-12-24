import { z } from 'zod';
import { searchQuerySchema } from './search.schema';

/**
 * Saved searches (E10.5, FR-SRC-2) — a named query a user keeps and re-runs.
 *
 * **A saved search stores a query, never results.** That single decision is what makes
 * sharing safe: running someone else's saved search re-applies the *caller's* permission trim,
 * so a learner opening an academic head's shared search sees only courses they could already
 * reach. Nothing about the sharing model needs to reason about content, because no content is
 * stored.
 *
 * What sharing *does* expose is the name and the query text — "Q3 withdrawals" is itself
 * information — which is why visibility is per-saved-search and defaults to PRIVATE.
 *
 * The `query` field reuses the live search bound rather than declaring its own, so a saved
 * search is always something `GET /search` will actually accept. Saving a query that can no
 * longer be run is a trap that only surfaces months later.
 */

export const SAVED_SEARCH_NAME_MAX = 60;
/** A person managing dozens of saved searches wants a manager, not a longer list. */
export const MAX_SAVED_SEARCHES = 50;

export const savedSearchVisibilitySchema = z.enum(['PRIVATE', 'SHARED']);
export type SavedSearchVisibility = z.infer<typeof savedSearchVisibilitySchema>;

/** The query bound, borrowed from the live search contract so the two cannot drift apart. */
const savedQuerySchema = searchQuerySchema.shape.q;

export const createSavedSearchSchema = z.object({
  name: z.string().trim().min(1, 'Give this search a name').max(SAVED_SEARCH_NAME_MAX),
  query: savedQuerySchema,
  visibility: savedSearchVisibilitySchema.default('PRIVATE'),
});
export type CreateSavedSearchDto = z.infer<typeof createSavedSearchSchema>;

/** Every field optional, but an empty patch is refused rather than silently doing nothing. */
export const updateSavedSearchSchema = z
  .object({
    name: z.string().trim().min(1).max(SAVED_SEARCH_NAME_MAX).optional(),
    query: savedQuerySchema.optional(),
    visibility: savedSearchVisibilitySchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change' });
export type UpdateSavedSearchDto = z.infer<typeof updateSavedSearchSchema>;

export const savedSearchSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  query: z.string(),
  visibility: savedSearchVisibilitySchema,
  /**
   * Whether the caller owns this one. The server decides it; only an owned search may be
   * edited or deleted, and the client uses this purely to decide which controls to render.
   */
  isMine: z.boolean(),
  /** Who shared it, shown on other people's searches so a name has an author. */
  ownerName: z.string().nullable(),
  createdAt: z.string(),
});
export type SavedSearch = z.infer<typeof savedSearchSchema>;
