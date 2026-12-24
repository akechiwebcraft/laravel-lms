'use client';

import { useTranslations } from 'next-intl';
import type { ThemeMode } from '../../lib/theme';
import { Icon } from '../ui/icon';
import { useTheme } from './theme-provider';

const ICON: Record<ThemeMode, string> = {
  light: 'Sun',
  dark: 'Moon',
  system: 'Monitor',
};

/**
 * Cycles light → dark → system. The label announces the current mode and what the
 * next activation will do, so screen-reader users aren't guessing at an icon.
 */
export function ThemeToggle() {
  const t = useTranslations();
  const { mode, cycle } = useTheme();

  return (
    <button
      type="button"
      onClick={cycle}
      className="rounded-md p-2 text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      aria-label={t('theme.toggle', { mode: t(`theme.${mode}`) })}
      title={t(`theme.${mode}`)}
    >
      <Icon name={ICON[mode]} size={18} />
    </button>
  );
}
