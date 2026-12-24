import type { Meta, StoryObj } from '@storybook/react';
import { Button } from './button';

const meta: Meta<typeof Button> = {
  title: 'Primitives/Button',
  component: Button,
  parameters: {
    layout: 'centered',
    // Storybook's a11y addon is configured to FAIL the build on a violation
    // (.storybook/preview.ts). A rule is never disabled here without a comment
    // explaining why the violation is a false positive.
    a11y: { test: 'error' },
  },
  args: { children: 'Create course' },
};

export default meta;
type Story = StoryObj<typeof Button>;

export const Primary: Story = {};
export const Secondary: Story = { args: { variant: 'secondary' } };
export const Ghost: Story = { args: { variant: 'ghost' } };
export const Danger: Story = { args: { variant: 'danger', children: 'Delete course' } };

export const Loading: Story = {
  args: { loading: true, children: 'Publishing' },
};

export const Disabled: Story = { args: { disabled: true } };

export const IconOnly: Story = {
  args: {
    size: 'icon',
    children: <span aria-hidden="true">+</span>,
    // Without this the control announces as "button" and nothing else.
    'aria-label': 'Add module',
  },
};

/** Every size at once, so touch-target regressions are visible at a glance. */
export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Button size="sm">Small</Button>
      <Button size="md">Medium</Button>
      <Button size="lg">Large</Button>
    </div>
  ),
};

export const OnDark: Story = {
  parameters: { backgrounds: { default: 'dark' }, theme: 'dark' },
  render: () => (
    <div data-theme="dark" className="flex gap-3 rounded-lg bg-surface-bg p-6">
      <Button>Primary</Button>
      <Button variant="secondary">Secondary</Button>
      <Button variant="ghost">Ghost</Button>
    </div>
  ),
};
