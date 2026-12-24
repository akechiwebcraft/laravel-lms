import { describe, expect, it } from 'vitest';
import { flattenNav, filterCommands, type Command } from '../nav-commands';
import { navigation } from '../../config/navigation';

// Identity label resolver for tests — labels are just their keys here.
const asKey = (key: string) => key;
const allow = () => true;
const deny = () => false;

describe('flattenNav', () => {
  it('flattens sections and one level of children into a single list', () => {
    const flat = flattenNav();
    expect(flat.length).toBeGreaterThan(navigation.length);
    // the admin parent and its children are all present
    expect(flat.find((c) => c.key === 'admin')).toBeTruthy();
    expect(flat.find((c) => c.key === 'admin-roles')?.parentLabelKey).toBe('nav.admin');
  });
});

describe('filterCommands', () => {
  const sample: Command[] = [
    { key: 'dashboard', href: '/dashboard', labelKey: 'Dashboard', icon: 'x', permission: null },
    { key: 'courses', href: '/courses', labelKey: 'Courses', icon: 'x', permission: 'course.catalog.view' },
    { key: 'finance', href: '/finance', labelKey: 'Finance', icon: 'x', permission: 'finance.invoice.view' },
  ];

  it('always shows permission:null items, hides items the user cannot reach', () => {
    const denied = filterCommands(sample, '', deny, asKey);
    expect(denied.map((c) => c.key)).toEqual(['dashboard']);

    const allowed = filterCommands(sample, '', allow, asKey);
    expect(allowed).toHaveLength(3);
  });

  it('gates by the specific permission', () => {
    const can = (p: string) => p === 'finance.invoice.view';
    const out = filterCommands(sample, '', can, asKey);
    expect(out.map((c) => c.key).sort()).toEqual(['dashboard', 'finance']);
  });

  it('filters by case-insensitive label substring', () => {
    const out = filterCommands(sample, 'fin', allow, asKey);
    expect(out.map((c) => c.key)).toEqual(['finance']);
  });

  it('matches on href too', () => {
    const out = filterCommands(sample, '/courses', allow, asKey);
    expect(out.map((c) => c.key)).toEqual(['courses']);
  });

  it('returns all permitted items for an empty query', () => {
    expect(filterCommands(sample, '   ', allow, asKey)).toHaveLength(3);
  });
});
