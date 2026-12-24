import { z } from 'zod';
import { contentStatusSchema } from '../course/course.schema';

/**
 * Global search contracts — the first E10 slice.
 *
 * One `GET /search?q=` endpoint (`search.global.query`) searches courses and lessons
 * inside the caller's tenant, **trimmed by what the caller may see**:
 *
 * - staff (`course.course.view`) search every live course, drafts included;
 * - learners search only the published courses they are enrolled in.
 *
 * The response says which trim applied (`scope`) so the web client can build the right
 * deep link (staff → the admin course page, learner → the player) without re-deriving
 * permissions — the API remains the authority, the scope is a routing hint only.
 */

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, 'Type at least 2 characters').max(100),
  limit: z.coerce.number().int().min(1).max(25).default(10),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

/**
 * What a hit can be.
 *
 * `person` and `batch` were added once each had a page to land on — a search result that opens
 * nothing is a worse answer than no result. Each is trimmed by its **own** permission
 * (`identity.user.view`, `learn.batch.view`) rather than by the course trim above: a learner who
 * may search their own courses must never turn up a list of the institute's people by typing a
 * common surname.
 */
export const searchResultTypeSchema = z.enum(['course', 'lesson', 'person', 'batch']);
export type SearchResultType = z.infer<typeof searchResultTypeSchema>;

export const searchResultSchema = z.object({
  type: searchResultTypeSchema,
  /** The matched entity's id (course, lesson, user or batch id). */
  id: z.string().uuid(),
  title: z.string(),
  /**
   * Context line: a course's summary, a lesson's "Course · Module · Unit" trail, a person's
   * email, a batch's course. Null when there is nothing to add.
   */
  subtitle: z.string().nullable(),
  /**
   * The course to open. Null for a person, who belongs to no single course — which is why this
   * is nullable rather than carrying an id the caller would then follow to the wrong page.
   */
  courseId: z.string().uuid().nullable(),
  /** Visible to staff so drafts are labelled; always PUBLISHED under the learner trim. */
  courseStatus: contentStatusSchema.nullable(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchScopeSchema = z.enum(['staff', 'learner']);
export type SearchScope = z.infer<typeof searchScopeSchema>;

export const searchResponseSchema = z.object({
  query: z.string(),
  scope: searchScopeSchema,
  results: z.array(searchResultSchema),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/**
 * Typeahead suggestions (E10.4) — `GET /search/suggest?q=`.
 *
 * A suggestion is a **title**, and a title is exactly what the trimmed search endpoint exists
 * to withhold. An untrimmed "just complete the word" endpoint would therefore leak precisely
 * what `GET /search` refuses: a learner typing "adv" would learn that *Advanced Thermodynamics
 * (draft)* exists. So suggest is not a separate lookup — it is the same permission-trimmed
 * search, projected down to distinct titles. One access path, one thing to get right.
 *
 * The floor is one character, unlike search's two: completing a word from its first letter is
 * the entire point of a typeahead, and the small limit keeps that cheap.
 */
export const suggestQuerySchema = z.object({
  q: z.string().trim().min(1, 'Type at least 1 character').max(100),
  limit: z.coerce.number().int().min(1).max(10).default(5),
});
export type SuggestQuery = z.infer<typeof suggestQuerySchema>;

export const suggestionSchema = z.object({
  /** The completed text — a course or lesson title the caller is allowed to know exists. */
  text: z.string(),
  /** Which kind of thing carries this title, so the client can show the right icon. */
  type: searchResultTypeSchema,
});
export type Suggestion = z.infer<typeof suggestionSchema>;

export const suggestResponseSchema = z.object({
  query: z.string(),
  scope: searchScopeSchema,
  suggestions: z.array(suggestionSchema),
});
export type SuggestResponse = z.infer<typeof suggestResponseSchema>;
