import { describe, expect, it } from 'vitest';
import { can, canAll, canAny, grantSatisfies, InvalidPermissionKeyError, parseKey, resolve } from './matcher';

describe('grantSatisfies', () => {
  it('matches an exact key', () => {
    expect(grantSatisfies('course.course.publish', 'course.course.publish')).toBe(true);
  });

  it('rejects a different action', () => {
    expect(grantSatisfies('course.course.view', 'course.course.publish')).toBe(false);
  });

  it('honours the superadmin wildcard', () => {
    expect(grantSatisfies('*', 'finance.invoice.refund')).toBe(true);
  });

  it('honours a module wildcard', () => {
    expect(grantSatisfies('course.*', 'course.lesson.update')).toBe(true);
  });

  it('honours a resource wildcard', () => {
    expect(grantSatisfies('course.course.*', 'course.course.delete')).toBe(true);
    expect(grantSatisfies('course.course.*', 'course.lesson.delete')).toBe(false);
  });

  it('does not let a shorter grant imply children without a wildcard', () => {
    expect(grantSatisfies('course.course', 'course.course.view')).toBe(false);
  });

  it('does not support partial-segment globs', () => {
    expect(grantSatisfies('cour*.course.view', 'course.course.view')).toBe(false);
  });

  it('does not let a longer grant match a shorter key', () => {
    expect(grantSatisfies('course.course.view.extra', 'course.course.view')).toBe(false);
  });
});

describe('can', () => {
  const grants = ['course.course.view', 'assess.*', 'learn.progress.write'];

  it('finds a matching grant', () => {
    expect(can(grants, 'assess.attempt.evaluate')).toBe(true);
  });

  it('returns false with no matching grant', () => {
    expect(can(grants, 'finance.invoice.view')).toBe(false);
  });

  it('rejects a required key containing a wildcard', () => {
    expect(() => can(grants, 'course.*')).toThrow(InvalidPermissionKeyError);
  });

  it('rejects a malformed required key', () => {
    expect(() => can(grants, 'course.view')).toThrow(InvalidPermissionKeyError);
  });
});

describe('canAll / canAny', () => {
  const grants = ['course.course.view', 'course.lesson.view'];

  it('canAll requires every key', () => {
    expect(canAll(grants, ['course.course.view', 'course.lesson.view'])).toBe(true);
    expect(canAll(grants, ['course.course.view', 'course.course.publish'])).toBe(false);
  });

  it('canAny requires one key', () => {
    expect(canAny(grants, ['course.course.publish', 'course.lesson.view'])).toBe(true);
    expect(canAny(grants, ['finance.invoice.view'])).toBe(false);
  });
});

describe('resolve', () => {
  it('lets a grant through when nothing denies it', () => {
    expect(resolve('course.course.publish', ['course.*'], [])).toBe(true);
  });

  it('lets DENY win over a broader ALLOW', () => {
    expect(resolve('course.course.publish', ['*'], ['course.course.publish'])).toBe(false);
  });

  it('lets a wildcard DENY win over an exact ALLOW', () => {
    expect(resolve('finance.invoice.refund', ['finance.invoice.refund'], ['finance.*'])).toBe(false);
  });
});

describe('parseKey', () => {
  it('splits a key into its parts', () => {
    expect(parseKey('assess.attempt.evaluate')).toEqual({
      module: 'assess',
      resource: 'attempt',
      action: 'evaluate',
    });
  });
});
