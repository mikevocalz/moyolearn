import type { Meta, StoryObj } from '@storybook/react-vite';
import { View, Text } from '@acme/ui/html';
import { Button } from '@nyc-tron/ui/components/Button';
import { IconButton } from '@nyc-tron/ui/components/IconButton';
import { Card } from '@nyc-tron/ui/components/Card';
import { TextField } from '@nyc-tron/ui/components/TextField';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { EmptyState } from '@nyc-tron/ui/components/feedback/EmptyState';
import { Spinner } from '@nyc-tron/ui/components/feedback/Spinner';
import { Dialog } from '@nyc-tron/ui/components/overlays/Dialog';
import { useState } from 'react';
import {
  TARGET,
  badgeLook,
  buttonLook,
  cardLook,
  emptyStateIconTile,
  iconButtonLook,
  type BadgeLookTone,
  type ButtonLookSize,
  type ButtonLookVariant,
} from './tron-styles';

/*
  The Moyo look on NYC-Tron controls. The controls are Tron's, imported from
  their exact subpaths; what this file documents is the pattern every call site
  follows — spread a look helper from tron-styles, then the site's own props.
  docs/ui/nyc-tron.md has the rules.
*/
const meta = { title: 'UI/NYC-Tron looks' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const VARIANTS: ButtonLookVariant[] = ['primary', 'accent', 'outline', 'ghost', 'highlighter', 'danger'];
const SIZES: ButtonLookSize[] = ['sm', 'md', 'lg', 'xl'];
const TONES: BadgeLookTone[] = ['neutral', 'primary', 'accent', 'success', 'attention', 'inverse', 'danger'];

export const Buttons: Story = {
  render: () => (
    <View className="gap-6 p-6">
      <View className="flex-row flex-wrap gap-3">
        {VARIANTS.map((variant) => (
          <Button key={variant} {...buttonLook({ variant })} title={variant} onPress={() => {}} />
        ))}
      </View>
      <View className="flex-row flex-wrap items-end gap-3">
        {SIZES.map((size) => (
          <Button key={size} {...buttonLook({ size })} title={`size ${size}`} onPress={() => {}} />
        ))}
        <Button {...buttonLook({ size: 'xl', targetSize: TARGET.young })} title="K–2 (72)" onPress={() => {}} />
      </View>
      <View className="flex-row flex-wrap gap-3">
        <Button {...buttonLook({ disabled: true })} title="Unavailable" disabled />
        <Button
          {...buttonLook({ variant: 'outline', disabled: true })}
          title="Saving"
          loading
          icon={<Spinner size="sm" label="Loading" />}
        />
        <IconButton {...iconButtonLook({ variant: 'outline' })} aria-label="Add" icon={<Text>＋</Text>} onPress={() => {}} />
      </View>
    </View>
  ),
};

export const CardsAndBadges: Story = {
  render: () => (
    <View className="gap-4 p-6">
      {(['flat', 'card', 'raised'] as const).map((elevation) => (
        <Card key={elevation} {...cardLook({ elevation })}>
          <Text variant="label">{`elevation ${elevation}`}</Text>
        </Card>
      ))}
      <View className="flex-row flex-wrap gap-2">
        {TONES.map((tone) => (
          <Badge key={tone} {...badgeLook(tone)} label={tone} />
        ))}
      </View>
    </View>
  ),
};

export const FieldsAndStates: Story = {
  render: () => (
    <View className="max-w-md gap-6 p-6">
      <TextField id="story-email" label="Email" helperText="We never share it" placeholder="you@school.org" />
      <TextField id="story-code" label="Class code" errorText="That code has expired" />
      <EmptyState
        illustration={<View aria-hidden className={emptyStateIconTile}><Text className="text-title">✎</Text></View>}
        title="No reports yet"
        description="Reports appear here as sessions close."
        action={<Button {...buttonLook({ variant: 'outline' })} title="Go to Today" onPress={() => {}} />}
      />
    </View>
  ),
};

function DialogDemo() {
  const [open, setOpen] = useState(true);
  return (
    <View className="p-6">
      <Button {...buttonLook()} title="Open dialog" onPress={() => setOpen(true)} />
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Archive this class?"
        description="Learners keep their history; the class leaves your list."
        footer={
          <>
            <Button {...buttonLook({ variant: 'ghost' })} title="Cancel" onPress={() => setOpen(false)} />
            <Button {...buttonLook({ variant: 'danger' })} title="Archive" onPress={() => setOpen(false)} />
          </>
        }
      />
    </View>
  );
}

export const DialogWithMoyoActions: Story = { render: () => <DialogDemo /> };
