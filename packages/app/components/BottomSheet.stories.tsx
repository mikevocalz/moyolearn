import type { Meta, StoryObj } from '@storybook/react-vite';
import { BottomSheet, SheetSurface } from './BottomSheet';
import { Button } from './Button';
import { HtmlText } from '@acme/ui/html';

const meta = {
  title: 'UI/BottomSheet',
  component: BottomSheet,
  args: {
    open: true,
    onClose: () => {},
    title: 'Session details',
    children: null,
  },
} satisfies Meta<typeof BottomSheet>;

export default meta;
type Story = StoryObj<typeof meta>;

// RN Modal portals outside the story canvas — the inline surface stories below
// are the reliable visual reference; this one exercises the modal wiring.
export const Open: Story = {
  args: {
    children: <HtmlText className="text-base text-text-muted">Everything you need for the session, in one place.</HtmlText>,
  },
};

export const Surface: Story = {
  render: () => (
    <SheetSurface title="Session details">
      <HtmlText className="text-base text-text-muted">
        Everything you need for the session, in one place.
      </HtmlText>
      <Button title="I&apos;ll be there" fullWidth className="mt-4" onPress={() => {}} />
    </SheetSurface>
  ),
};

export const SurfaceWithoutTitle: Story = {
  render: () => (
    <SheetSurface>
      <HtmlText className="text-base text-text">Share this concert with a friend.</HtmlText>
    </SheetSurface>
  ),
};
