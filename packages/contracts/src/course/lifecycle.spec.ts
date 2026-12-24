import { describe, it, expect } from 'vitest';
import { COURSE_TRANSITIONS, availableTransitions, courseTransitionSchema } from './lifecycle';
import { contentStatusSchema } from './course.schema';

/**
 * The publishing state machine is shared by the API (enforcement) and the UI (which
 * buttons to show), so it is worth pinning down independently of either.
 */
describe('course lifecycle state machine', () => {
  it('offers the right transitions from each status', () => {
    expect(availableTransitions('DRAFT').sort()).toEqual(['archive', 'publish', 'submit']);
    expect(availableTransitions('IN_REVIEW').sort()).toEqual(['approve', 'archive', 'reject']);
    expect(availableTransitions('PUBLISHED').sort()).toEqual(['archive', 'unpublish']);
    expect(availableTransitions('ARCHIVED')).toEqual(['restore']);
  });

  it('never offers a transition whose source does not include the status', () => {
    for (const status of contentStatusSchema.options) {
      for (const action of availableTransitions(status)) {
        expect(COURSE_TRANSITIONS[action].from).toContain(status);
      }
    }
  });

  it('lands every non-archived status somewhere reachable and reversible', () => {
    // Draft can reach published (submit→approve or publish) and archived.
    expect(COURSE_TRANSITIONS.submit.to).toBe('IN_REVIEW');
    expect(COURSE_TRANSITIONS.approve.to).toBe('PUBLISHED');
    expect(COURSE_TRANSITIONS.publish.to).toBe('PUBLISHED');
    // Everything can come back to DRAFT (reject / unpublish / restore).
    expect(COURSE_TRANSITIONS.reject.to).toBe('DRAFT');
    expect(COURSE_TRANSITIONS.unpublish.to).toBe('DRAFT');
    expect(COURSE_TRANSITIONS.restore.to).toBe('DRAFT');
  });

  it('maps each transition to a course permission key', () => {
    for (const action of courseTransitionSchema.options) {
      expect(COURSE_TRANSITIONS[action].permission).toMatch(
        /^course\.course\.(submit|approve|publish|archive)$/,
      );
    }
  });
});
