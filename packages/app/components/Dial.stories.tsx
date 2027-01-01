// The dial, side by side — the design language made inspectable before any
// screen exists. Doc 03 §6 PR-1: "Storybook page rendering every component at
// both temperatures."
// SOT-KEYWORDS: dial stories hot cool temperature specimen comparison
import type { Meta, StoryObj } from '@storybook/react-vite';


import { Dial, type DialTemperature } from './Dial';
import { HtmlHeading, Paragraph, Section, HtmlText, View } from '@acme/ui/html';
import { cardLook, badgeLook, buttonLook } from './tron-styles';
import { Card } from '@nyc-tron/ui/components/Card';
import { Badge } from '@nyc-tron/ui/components/feedback/Badge';
import { Button } from '@nyc-tron/ui/components/Button';
import { TextField } from '@nyc-tron/ui/components/TextField';

// No `component:` — Dial's `children` is required, which would make `args`
// mandatory on every story and defeat the point of a render-only comparison.
const meta = { title: 'Foundations/Dial' } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const LABEL = 'font-mono text-xs font-bold uppercase tracking-widest text-text-muted';

/** One column of the comparison — identical children, only the temperature differs. */
function Column({ temperature, caption }: { temperature: DialTemperature; caption: string }) {
  return (
    <View className="flex-1 gap-stack">
      <HtmlText className={LABEL}>{caption}</HtmlText>
      <Dial temperature={temperature}>
        <View className="gap-4">
          <Card {...cardLook({ className: 'gap-element' })}>
            <HtmlHeading level={3} className="font-sans text-lg font-bold text-text">
              Long division
            </HtmlHeading>
            <Paragraph className="font-sans text-sm text-text-muted">
              Daniel worked through remainders today and asked for one more example.
            </Paragraph>
            <View className="flex-row flex-wrap gap-element pt-1">
              <Badge {...badgeLook('danger')} label="Mastery 41%" />
              <Badge {...badgeLook()} label="Needs review" />
            </View>
          </Card>

          <View className="flex-row flex-wrap gap-element">
            <Button {...buttonLook()} title="Book a session" />
            <Button {...buttonLook({ variant: 'outline' })} title="Reschedule" />
          </View>

          <TextField id="dial-note-for-the-guardian" label="Note for the guardian" placeholder="What went well?" />
        </View>
      </Dial>
    </View>
  );
}

/**
 * The whole point: the children are byte-identical between the two columns.
 * Only the wrapper's temperature changes, and radius, shadow and border colour
 * all move — no component takes a dial prop.
 */
export const HotAndCool: Story = {
  render: () => (
    <Section className="flex-row flex-wrap gap-group bg-surface p-6">
      <Column temperature="hot" caption="Hot · learner + family" />
      <Column temperature="cool" caption="Cool · ops + educator" />
    </Section>
  ),
};

/**
 * How doc 02 §5.3 says the parent shells are built — "cool structure, hot
 * accents on child-related cards". Nesting is the whole mechanism.
 */
export const NestedParentSurface: Story = {
  render: () => (
    <Dial temperature="cool">
      <Section className="gap-4 bg-surface p-6">
        <HtmlText className={LABEL}>Cool structure</HtmlText>
        <Card {...cardLook({ className: 'gap-stack' })}>
          <HtmlHeading level={3} className="font-sans text-lg font-bold text-text">
            This week
          </HtmlHeading>
          <Paragraph className="font-sans text-sm text-text-muted">
            Ops chrome: hairline border, whisper of a shadow, tighter radius.
          </Paragraph>

          <Dial temperature="hot">
            <Card {...cardLook({ className: 'gap-1 bg-highlighter' })}>
              <HtmlText className="font-sans text-sm font-bold text-on-highlighter">
                Amina hit 95% on place value
              </HtmlText>
              <HtmlText className="font-mono text-xs text-on-highlighter">Tue 24 Jun · 11:15</HtmlText>
            </Card>
          </Dial>
        </Card>
      </Section>
    </Dial>
  ),
};
