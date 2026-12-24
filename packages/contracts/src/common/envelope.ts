import { z } from 'zod';

/**
 * The response envelope, defined once and shared by the API and every client.
 *
 * One shape means client code never branches on "which endpoint is this" to find the
 * data, and pagination works identically everywhere. See docs/05-API.md §1.
 */

export const cursorSchema = z.object({
  next: z.string().nullable(),
  hasMore: z.boolean(),
});

export const responseMetaSchema = z.object({
  requestId: z.string(),
  cursor: cursorSchema.optional(),
  /** Only present when the endpoint can count cheaply. Never guessed. */
  total: z.number().int().nonnegative().optional(),
});

export type ResponseMeta = z.infer<typeof responseMetaSchema>;

export const successSchema = <T extends z.ZodTypeAny>(data: T) =>
  z.object({ data, meta: responseMetaSchema });

export const listSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({ data: z.array(item), meta: responseMetaSchema });

export interface Success<T> {
  data: T;
  meta: ResponseMeta;
}

export interface Paginated<T> {
  data: T[];
  meta: ResponseMeta;
}

/**
 * Errors follow RFC 7807 (`application/problem+json`) so any HTTP client — ours or a
 * tenant's integration — can handle them without bespoke parsing.
 */
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  detail: z.string().optional(),
  code: z.string(),
  requestId: z.string(),
  errors: z.array(z.object({ field: z.string(), message: z.string() })).optional(),
});

export type Problem = z.infer<typeof problemSchema>;

/** Machine-readable error codes. Clients switch on these, never on message text. */
export const ERROR_CODES = {
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  QUOTA_EXCEEDED: 'QUOTA_EXCEEDED',
  RATE_LIMITED: 'RATE_LIMITED',
  LOCKED: 'LOCKED',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL: 'INTERNAL',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/**
 * Cursor pagination is the default. Offset pagination exists only for small admin
 * lists: at a million audit rows, OFFSET 900000 reads and discards 900,000 rows on
 * every page turn, and rows shift under the reader between pages.
 */
export const cursorPaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().optional(),
});

export const offsetPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(25),
});

export type CursorPagination = z.infer<typeof cursorPaginationSchema>;
export type OffsetPagination = z.infer<typeof offsetPaginationSchema>;

/** `?sort=-createdAt,title` — sorting is always server-side. */
export const sortSchema = z
  .string()
  .regex(/^-?[a-zA-Z][a-zA-Z0-9_]*(,-?[a-zA-Z][a-zA-Z0-9_]*)*$/, 'Invalid sort expression')
  .optional();

export function parseSort(expression?: string): Array<{ field: string; direction: 'asc' | 'desc' }> {
  if (!expression) return [];
  return expression.split(',').map((part) => ({
    field: part.startsWith('-') ? part.slice(1) : part,
    direction: part.startsWith('-') ? 'desc' : 'asc',
  }));
}
