import { z } from 'zod';
import type { ContentStatus } from './course.schema';

/**
 * The course publishing workflow — one state machine, shared by the API (which enforces
 * it) and the UI (which offers only the transitions valid from the current state). Having
 * both read the same table is the point: the buttons a user sees and the transitions the
 * server allows can never drift apart.
 *
 * DRAFT ──submit──▶ IN_REVIEW ──approve──▶ PUBLISHED
 *   │                   │
 *   └──publish──────────┘ (admin fast-path)      IN_REVIEW ──reject──▶ DRAFT
 * PUBLISHED ──unpublish──▶ DRAFT     any ──archive──▶ ARCHIVED ──restore──▶ DRAFT
 */

export const courseTransitionSchema = z.enum([
  'submit',
  'approve',
  'reject',
  'publish',
  'unpublish',
  'archive',
  'restore',
]);
export type CourseTransition = z.infer<typeof courseTransitionSchema>;

export interface TransitionSpec {
  /** States the course may be in for this transition to be legal. */
  from: ContentStatus[];
  to: ContentStatus;
  /** Catalog key the caller must hold — enforced by the API guard, mirrored by the UI. */
  permission: string;
}

export const COURSE_TRANSITIONS: Record<CourseTransition, TransitionSpec> = {
  submit: { from: ['DRAFT'], to: 'IN_REVIEW', permission: 'course.course.submit' },
  approve: { from: ['IN_REVIEW'], to: 'PUBLISHED', permission: 'course.course.approve' },
  reject: { from: ['IN_REVIEW'], to: 'DRAFT', permission: 'course.course.approve' },
  publish: { from: ['DRAFT'], to: 'PUBLISHED', permission: 'course.course.publish' },
  unpublish: { from: ['PUBLISHED'], to: 'DRAFT', permission: 'course.course.publish' },
  archive: { from: ['DRAFT', 'IN_REVIEW', 'PUBLISHED'], to: 'ARCHIVED', permission: 'course.course.archive' },
  restore: { from: ['ARCHIVED'], to: 'DRAFT', permission: 'course.course.archive' },
};

/** Transitions legal from a given status, ignoring permissions (the UI adds those). */
export function availableTransitions(status: ContentStatus): CourseTransition[] {
  return (Object.keys(COURSE_TRANSITIONS) as CourseTransition[]).filter((action) =>
    COURSE_TRANSITIONS[action].from.includes(status),
  );
}

/** Optional note captured when rejecting a submission (audited, not stored separately yet). */
export const rejectCourseSchema = z.object({ reason: z.string().max(500).optional() });
export type RejectCourseDto = z.infer<typeof rejectCourseSchema>;
