import { describe, expect, it } from 'vitest';
import { applyThemeMode, nextThemeMode, parseThemeMode, resolveTheme } from '../theme';

describe('theme helpers', () => {
  it('parses valid modes and falls back to system', () => {
    expect(parseThemeMode('light')).toBe('light');
    expect(parseThemeMode('dark')).toBe('dark');
    expect(parseThemeMode('system')).toBe('system');
    expect(parseThemeMode(null)).toBe('system');
    expect(parseThemeMode('purple')).toBe('system');
    expect(parseThemeMode(undefined)).toBe('system');
  });

  it('resolves system against the OS preference, and honours explicit modes', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    // explicit modes beat the OS in both directions
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('cycles light → dark → system → light', () => {
    expect(nextThemeMode('light')).toBe('dark');
    expect(nextThemeMode('dark')).toBe('system');
    expect(nextThemeMode('system')).toBe('light');
  });

  it('sets the data-theme attribute for explicit modes and removes it for system', () => {
    const attrs: Record<string, string> = {};
    const root = {
      setAttribute: (k: string, v: string) => {
        attrs[k] = v;
      },
      removeAttribute: (k: string) => {
        delete attrs[k];
      },
    } as unknown as HTMLElement;

    applyThemeMode('dark', root);
    expect(attrs['data-theme']).toBe('dark');

    applyThemeMode('light', root);
    expect(attrs['data-theme']).toBe('light');

    applyThemeMode('system', root);
    expect(attrs['data-theme']).toBeUndefined();
  });
});
