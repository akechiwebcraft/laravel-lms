import { describe, expect, it } from 'vitest';
import type { PermissionCatalog } from '@akechi/contracts';
import {
  buildMatrix,
  diffPermissions,
  moduleKeys,
  moduleLabel,
  toggleKey,
  toggleModule,
} from '../permission-matrix';

const catalog: PermissionCatalog = {
  total: 5,
  modules: {
    course: [
      { key: 'course.course.view', description: 'See courses' },
      { key: 'course.course.update', description: 'Edit a course' },
    ],
    authz: [
      { key: 'authz.role.view', description: 'See roles and what they grant' },
      { key: 'authz.role.update', description: 'Change what a role can do' },
    ],
    identity: [{ key: 'identity.user.view', description: 'See user accounts', sensitive: true }],
  },
};

describe('buildMatrix', () => {
  it('sorts modules alphabetically so the editor is scannable', () => {
    expect(buildMatrix(catalog, new Set()).map((m) => m.module)).toEqual(['authz', 'course', 'identity']);
  });

  it('reports all / some / none per module', () => {
    const matrix = buildMatrix(catalog, new Set(['course.course.view']));
    const course = matrix.find((m) => m.module === 'course');
    const authz = matrix.find((m) => m.module === 'authz');

    expect(course).toMatchObject({ selectedCount: 1, all: false, some: true });
    expect(authz).toMatchObject({ selectedCount: 0, all: false, some: false });
  });

  it('marks a fully granted module as all, not some', () => {
    const matrix = buildMatrix(catalog, new Set(['identity.user.view']));
    expect(matrix.find((m) => m.module === 'identity')).toMatchObject({ all: true, some: false });
  });

  it('filters on key, description or module name', () => {
    expect(buildMatrix(catalog, new Set(), 'role').map((m) => m.module)).toEqual(['authz']);
    expect(buildMatrix(catalog, new Set(), 'See courses').map((m) => m.module)).toEqual(['course']);
    expect(buildMatrix(catalog, new Set(), 'identity').map((m) => m.module)).toEqual(['identity']);
  });

  it('drops modules with no match rather than rendering an empty group', () => {
    expect(buildMatrix(catalog, new Set(), 'nothing-matches-this')).toEqual([]);
  });

  /**
   * The important one: counts must describe the whole module even while the view is
   * filtered, or "select all" silently drops grants the administrator cannot currently see.
   */
  it('counts the whole module even when the view is filtered', () => {
    const matrix = buildMatrix(catalog, new Set(['course.course.view', 'course.course.update']), 'view');
    const course = matrix.find((m) => m.module === 'course');

    expect(course?.permissions).toHaveLength(1);
    expect(course?.selectedCount).toBe(2);
    expect(course?.all).toBe(true);
  });
});

describe('toggles', () => {
  it('grants and revokes a whole module without touching other modules', () => {
    const start = new Set(['authz.role.view']);
    const granted = toggleModule(start, moduleKeys(catalog, 'course'), true);
    expect([...granted].sort()).toEqual(['authz.role.view', 'course.course.update', 'course.course.view']);

    const revoked = toggleModule(granted, moduleKeys(catalog, 'course'), false);
    expect([...revoked]).toEqual(['authz.role.view']);
  });

  it('never mutates the set it was given', () => {
    const start = new Set(['authz.role.view']);
    toggleKey(start, 'course.course.view');
    toggleModule(start, moduleKeys(catalog, 'course'), true);
    expect([...start]).toEqual(['authz.role.view']);
  });

  it('toggles one key on and off', () => {
    const on = toggleKey(new Set(), 'course.course.view');
    expect(on.has('course.course.view')).toBe(true);
    expect(toggleKey(on, 'course.course.view').has('course.course.view')).toBe(false);
  });

  it('returns no keys for an unknown module instead of throwing', () => {
    expect(moduleKeys(catalog, 'nope')).toEqual([]);
  });
});

describe('diffPermissions', () => {
  it('names what a save would add and remove', () => {
    const diff = diffPermissions(
      ['course.course.view', 'authz.role.view'],
      new Set(['course.course.view', 'identity.user.view']),
    );
    expect(diff.added).toEqual(['identity.user.view']);
    expect(diff.removed).toEqual(['authz.role.view']);
    expect(diff.changed).toBe(true);
  });

  it('reports no change when the selection matches, regardless of order', () => {
    const diff = diffPermissions(['b.b.b', 'a.a.a'], new Set(['a.a.a', 'b.b.b']));
    expect(diff.changed).toBe(false);
    expect(diff.added).toEqual([]);
    expect(diff.removed).toEqual([]);
  });

  it('treats clearing everything as a removal, not as nothing to do', () => {
    const diff = diffPermissions(['a.a.a'], new Set());
    expect(diff.removed).toEqual(['a.a.a']);
    expect(diff.changed).toBe(true);
  });
});

describe('moduleLabel', () => {
  it('capitalises for display without touching the key', () => {
    expect(moduleLabel('authz')).toBe('Authz');
    expect(moduleLabel('')).toBe('');
  });
});
