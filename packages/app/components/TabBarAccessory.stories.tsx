import type { Meta, StoryObj } from '@storybook/react-vite';
import { TabBarAccessory } from './TabBarAccessory';
import { HtmlText, View } from '@acme/ui/html';

const meta = {
  title: 'UI/TabBarAccessory',
  component: TabBarAccessory,
  args: {
    children: (
      <HtmlText className="text-sm text-text">
        Your download is ready to view
      </HtmlText>
    ),
  },
} satisfies Meta<typeof TabBarAccessory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Pressable: Story = {
  args: {
    onPress: () => {},
    'aria-label': 'Open the mini player',
    children: (
      <View className="flex-row items-center gap-stack">
        <HtmlText className="text-sm font-medium text-text">Now playing</HtmlText>
        <HtmlText className="text-sm text-text-muted">Ride On, King Jesus</HtmlText>
      </View>
    ),
  },
};

export const AccentTone: Story = {
  args: {
    tone: 'accent',
    children: (
      <HtmlText className="text-sm font-medium text-on-accent">
        Download in progress — 3 of 12 tracks
      </HtmlText>
    ),
  },
};
