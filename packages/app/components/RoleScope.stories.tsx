// The "one product, five doors" claim, made reviewable (doc 36 §5): the SAME
// shell skeleton — header underline, avatar ring, tab indicator underlay, the
// three §5 slots a mobile shell owns — rendered once per role, so the only
// thing that may differ between columns is the accent hue. Admin renders the
// identical skeleton with no accent at all: graphite is the proof that the
// system, not the colour, carries the design. This file is the allowlisted
// review surface in tooling/check-role-accent.mjs.
// SOT-KEYWORDS: role scope stories accent doors specimen shell skeleton review
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { AccentRole } from '@acme/theme';
import { accentRoles } from '@acme/theme';
import { avatarFrame } from './tron-styles';
import { Avatar } from '@nyc-tron/ui/components/content/Avatar';
import { RoleScope } from './RoleScope';
import { HtmlText, View } from '@acme/ui/html';

const meta = { title: 'Foundations/RoleScope' } satisfies Meta;
export default meta;
type Story = StoryObj;

const LABEL = 'font-mono text-xs font-bold uppercase tracking-widest text-text-muted';

const DOORS: Record<
  AccentRole,
  { door: string; person: string; landing: string; tabs: [string, string, string] }
> = {
  learner: { door: 'Learner', person: 'Amara Diallo', landing: 'Lands on the camera', tabs: ['Home', 'Practice', 'You'] },
  guardian: { door: 'Guardian', person: 'Ngozi Diallo', landing: 'Lands on the newest report', tabs: ['Family', 'Reports', 'You'] },
  tutor: { door: 'Tutor', person: 'Maya Rodriguez', landing: 'Lands on the next session', tabs: ['Sessions', 'Notes', 'You'] },
  teacher: { door: 'Teacher', person: 'Ms. Liu', landing: 'Lands on assignments', tabs: ['Today', 'Class', 'You'] },
  org: { door: 'Org', person: 'Sam Ortiz', landing: "Lands on today's exceptions", tabs: ['Today', 'People', 'You'] },
  school: { door: 'School', person: 'Principal Okonkwo', landing: 'Lands on weekly report', tabs: ['Outcomes', 'Teachers', 'You'] },
  district: { door: 'District', person: 'Dr. Adeyemi', landing: 'Lands on outcomes', tabs: ['Outcomes', 'Schools', 'You'] },
};

/**
 * The skeleton is identical in every column on purpose — a reviewer should be
 * able to cover the captions and still tell the doors apart by hue alone.
 * `accented: false` is the admin column: same bones, underline drops to the
 * structural hairline, the active tab sits on sunken paper, the ring is gone.
 */
function ShellSkeleton({
  door,
  person,
  landing,
  tabs,
  accented,
}: {
  door: string;
  person: string;
  landing: string;
  tabs: [string, string, string];
  accented: boolean;
}) {
  return (
    <View className="w-56 gap-stack rounded-card border-2 border-border bg-surface-raised p-inset shadow-card">
      <View className="gap-1">
        <HtmlText className="text-title text-text">{door}</HtmlText>
        <View className={`h-1 w-14 rounded-full ${accented ? 'bg-role-accent' : 'bg-border-soft'}`} />
      </View>
      <View className="flex-row items-center gap-element">
        {accented ? (
          <View className="rounded-lg bg-role-accent p-1">
            <Avatar rounded={false} className={avatarFrame} name={person} size="md" />
          </View>
        ) : (
          <Avatar rounded={false} className={avatarFrame} name={person} size="md" />
        )}
        <View className="flex-1 gap-0.5">
          <HtmlText className="text-label text-text">{person}</HtmlText>
          <HtmlText className="text-caption text-text-muted">{landing}</HtmlText>
        </View>
      </View>
      <View className="flex-row items-center gap-element pt-1">
        <View
          className={`items-center rounded-control px-2 py-1 ${accented ? 'bg-role-accent-underlay' : 'bg-surface-sunken'}`}
        >
          <HtmlText className="text-label text-text">{tabs[0]}</HtmlText>
          <View className={`mt-1 h-0.5 w-6 rounded-full ${accented ? 'bg-role-accent' : 'bg-border-soft'}`} />
        </View>
        <HtmlText className="text-label text-text-muted">{tabs[1]}</HtmlText>
        <HtmlText className="text-label text-text-muted">{tabs[2]}</HtmlText>
      </View>
    </View>
  );
}

export const FiveDoors: Story = {
  render: () => (
    <View className="gap-group bg-surface p-6">
      <HtmlText className={LABEL}>same skeleton · only the accent token changes</HtmlText>
      <View className="flex-row flex-wrap gap-group">
        {accentRoles.map((role) => (
          <View key={role} className="gap-element">
            <HtmlText className={LABEL}>{role}</HtmlText>
            <RoleScope role={role}>
              <ShellSkeleton accented {...DOORS[role]} />
            </RoleScope>
          </View>
        ))}
        <View className="gap-element">
          <HtmlText className={LABEL}>admin — no accent</HtmlText>
          <ShellSkeleton
            door="Admin"
            person="Platform ops"
            landing="The back office earns no colour"
            tabs={['Queues', 'Flags', 'You']}
            accented={false}
          />
        </View>
      </View>
    </View>
  ),
};
