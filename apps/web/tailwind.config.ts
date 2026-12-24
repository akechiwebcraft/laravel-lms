import type { Config } from 'tailwindcss';
import preset from '@akechi/ui/tailwind-preset';

/**
 * The scale is defined once in @akechi/ui and extended here only with app-specific
 * content paths. Redeclaring the theme would let the app and Storybook disagree about
 * what `bg-surface-muted` means.
 */
const config: Config = {
  presets: [preset],
  content: ['./src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
};

export default config;
