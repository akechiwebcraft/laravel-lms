import type { Preview } from '@storybook/react';
import '../src/styles/tokens.css';

/**
 * Accessibility is a build gate, not a report.
 *
 * `test: 'error'` makes an axe violation fail `storybook test` and therefore CI. The
 * alternative — a dashboard everyone means to check — is how a design system ships
 * inaccessible components for a year (docs/07-UIUX.md §9).
 */
const preview: Preview = {
  parameters: {
    controls: { matchers: { color: /(background|color)$/i, date: /Date$/i } },
    a11y: {
      test: 'error',
      config: {
        rules: [
          // Stories render in isolation without a page landmark structure; this rule
          // is meaningful on a page, not on a single component.
          { id: 'region', enabled: false },
        ],
      },
    },
    backgrounds: {
      default: 'light',
      values: [
        { name: 'light', value: '#fcfcfd' },
        { name: 'dark', value: '#17171c' },
      ],
    },
    viewport: {
      viewports: {
        mobile: { name: 'Mobile 360', styles: { width: '360px', height: '740px' } },
        tablet: { name: 'Tablet 768', styles: { width: '768px', height: '1024px' } },
        desktop: { name: 'Desktop 1440', styles: { width: '1440px', height: '1024px' } },
      },
    },
  },
  globalTypes: {
    theme: {
      description: 'Both themes must pass contrast — dark is not an afterthought.',
      defaultValue: 'light',
      toolbar: {
        icon: 'circlehollow',
        items: [
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
      },
    },
  },
  decorators: [
    (Story, context) => {
      const theme = context.globals.theme as string;
      document.documentElement.setAttribute('data-theme', theme);
      return Story();
    },
  ],
};

export default preview;
