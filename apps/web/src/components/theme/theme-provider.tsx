'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  THEME_KEY,
  type ThemeMode,
  applyThemeMode,
  nextThemeMode,
  parseThemeMode,
  resolveTheme,
} from '../../lib/theme';

interface ThemeContextValue {
  mode: ThemeMode;
  /** The concrete theme actually painting right now. */
  resolved: 'light' | 'dark';
  setMode: (mode: ThemeMode) => void;
  cycle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const prefersDark = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;

/**
 * Owns the user's theme choice: persists it, applies it to <html>, and keeps the
 * resolved theme in sync when the OS preference changes while on "system".
 *
 * The initial paint is handled by the no-flash inline script in the root layout;
 * this provider takes over on hydration.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [resolved, setResolved] = useState<'light' | 'dark'>('light');

  // Hydrate from storage once mounted.
  useEffect(() => {
    const stored = parseThemeMode(localStorage.getItem(THEME_KEY));
    setModeState(stored);
    setResolved(resolveTheme(stored, prefersDark()));
  }, []);

  // React to OS changes while following the system.
  useEffect(() => {
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setResolved(resolveTheme('system', mq.matches));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    setResolved(resolveTheme(next, prefersDark()));
    applyThemeMode(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage may be unavailable (private mode); the attribute still applied */
    }
  }, []);

  const cycle = useCallback(() => setMode(nextThemeMode(mode)), [mode, setMode]);

  return <ThemeContext.Provider value={{ mode, resolved, setMode, cycle }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>');
  return ctx;
}
