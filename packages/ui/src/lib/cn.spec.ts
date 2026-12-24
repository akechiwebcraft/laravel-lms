import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('joins class names', () => {
    expect(cn('a', 'b')).toBe('a b');
  });

  it('drops falsy values', () => {
    expect(cn('a', false, undefined, null, 'b')).toBe('a b');
  });

  it('supports conditional objects', () => {
    expect(cn('base', { active: true, hidden: false })).toBe('base active');
  });

  it('lets a later Tailwind utility win over an earlier one in the same group', () => {
    // This is the whole reason twMerge is here: without it both classes are emitted
    // and the winner depends on stylesheet order, so a consumer overriding a
    // component's padding via className works only sometimes.
    expect(cn('px-4', 'px-6')).toBe('px-6');
  });

  it('does not collapse utilities from different groups', () => {
    expect(cn('px-4', 'py-2')).toBe('px-4 py-2');
  });

  it('resolves conflicting colour utilities', () => {
    expect(cn('text-fg-muted', 'text-brand')).toBe('text-brand');
  });
});
