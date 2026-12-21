'use client';
// Settings — reached from Profile. Preferences, appearance, and session
// controls live here; identity stays on the profile screen.
import { useRouter } from 'solito/navigation';
import { isBillingRole } from '@acme/auth';
import { Section, View, Pressable, Heading, Text } from '@acme/ui/html';
import { FadeIn, cardLook, buttonLook } from '../../components';
import { Card } from '@nyc-tron/ui/components/Card';
import { Switch } from '@nyc-tron/ui/components/forms/Switch';
import { Button } from '@nyc-tron/ui/components/Button';
import { PermissionChecklist } from '../permissions';
import { authClient, useAppSession } from '../../providers/session';
import { useProfile, type ThemePreference } from '../profile/profile.store';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function ThemeSegment() {
  const theme = useProfile((s) => s.theme);
  const setTheme = useProfile((s) => s.setTheme);
  return (
    <View className="flex-row gap-1 self-start rounded-lg border-2 border-border bg-surface-sunken p-1">
      {THEME_OPTIONS.map((option) => {
        const active = theme === option.value;
        return (
          <Pressable
            key={option.value}
            role="radio"
            aria-checked={active}
            aria-label={option.label}
            onPress={() => setTheme(option.value)}
            className={`rounded-md px-4 py-1.5 transition-colors duration-fast ${
              active ? 'border-2 border-border-strong bg-primary' : 'hover:bg-surface-raised/60'
            }`}
          >
            <Text variant="caption" className={active ? 'font-semibold text-on-primary' : 'text-text-muted'}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SettingsContent({ managePlanHref }: { managePlanHref?: string }) {
  const p = useProfile();
  const router = useRouter();
  const { activeContext, memberships } = useAppSession();

  /*
    RoleShell's `billingOnly` gate, applied the same way here (nav.ts law, one
    resolution, never a second): the owner KIND always passes — an owner IS a
    billing role, and mock personas carry no organizationRole to read — and a
    staff hat passes only when its membership's organizationRole is one
    `isBillingRole` admits (finance). Everyone else gets ABSENCE, never a
    disabled row (sys.settings permission path), which also keeps PW-03b:
    no plan surface ever renders for a learner session.
  */
  const activeMembership = memberships.find((m) => m.orgId === activeContext.orgId);
  const mayBill =
    activeContext.kind === 'owner' || isBillingRole(activeMembership?.organizationRole);

  const signOut = async () => {
    // Replace to the dispatcher, not a login deep-link: the front door (doc 38
    // FD-01/FD-02) owns where an anon session lands on each platform. `finally`
    // so a failed revocation still leaves the settings surface instead of
    // stranding the person on a dead button.
    try {
      await authClient.signOut();
    } finally {
      router.replace('/');
    }
  };

  return (
    <View className="gap-group md:gap-10 lg:gap-12">
      <FadeIn>
        <Section className="gap-1">
          <Heading level={1} size="display-sm">Settings</Heading>
          <Text tone="muted">Notifications, appearance, and your session.</Text>
        </Section>
      </FadeIn>

      <FadeIn delay={80}>
        <Card {...cardLook({ className: 'gap-4' })}>
          <View className="gap-1">
            <Text variant="heading">Preferences</Text>
            <Text variant="caption" tone="muted">Notifications and visibility.</Text>
          </View>
          <Switch value={p.notifications} onValueChange={p.setNotifications} label="Push notifications" />
          <Switch value={p.digest} onValueChange={p.setDigest} label="Weekly email digest" />
          <Switch value={p.publicProfile} onValueChange={p.setPublicProfile} label="Public profile" />
        </Card>
      </FadeIn>

      <FadeIn delay={140}>
        <Card {...cardLook({ className: 'gap-4' })}>
          <View className="gap-1">
            <Text variant="heading">Appearance</Text>
            <Text variant="caption" tone="muted">Follow the device, or pick a side.</Text>
          </View>
          <ThemeSegment />
        </Card>
      </FadeIn>

      {/*
        PERMISSIONS, WHERE A GUARDIAN CAN ACTUALLY REACH THEM.

        Android silently ignores a permission request once it has been refused
        twice — no dialog, no error, the feature just fails — so a checklist
        that only appears in front of a feature has no answer for a child who
        already said no. This is the page they can come back to, and it is the
        only surface in the app that can send them to system settings.
      */}
      <FadeIn delay={170}>
        <Card {...cardLook({ className: 'gap-4' })}>
          <View className="gap-1">
            <Text variant="heading">Permissions</Text>
            <Text variant="caption" tone="muted">
              What this app asks your device for, and why.
            </Text>
          </View>
          <PermissionChecklist />
        </Card>
      </FadeIn>

      {/*
        DECISION — the plan row is role-gated AND host-gated: it renders only
        when the session may bill (owner/finance, the RoleShell resolution
        above) and the mounting screen supplied the href — the web fork passes
        /settings/org; native passes nothing because no such route exists on
        mobile, and a door to a 404 is worse than absence. Absent, never
        disabled (sys.settings permission law).
      */}
      {mayBill && managePlanHref ? (
        <FadeIn delay={200}>
          <Card {...cardLook({ className: 'gap-stack' })}>
            <View className="gap-1">
              <Text variant="heading">Plan</Text>
              <Text variant="caption" tone="muted">Your organization’s plan and billing summary.</Text>
            </View>
            <View className="flex-row">
              <Button
                {...buttonLook({ variant: 'outline' })}
                title="Manage plan"
                onPress={() => router.push(managePlanHref)}
              />
            </View>
          </Card>
        </FadeIn>
      ) : null}

      <FadeIn delay={260}>
        <Card {...cardLook({ className: 'gap-stack' })}>
          <View className="gap-1">
            <Text variant="heading">Session</Text>
            <Text variant="caption" tone="muted">Sign out on this device only.</Text>
          </View>
          <View className="flex-row gap-stack">
            <Button {...buttonLook({ variant: 'outline' })} title="Sign out" onPress={() => { void signOut(); }} />
          </View>
        </Card>
      </FadeIn>

      {/*
        FD-26, wired. The row was removed once as a dead control
        (`onPress={() => {}}`) with the decision recorded here — absence over a
        ghost, returning WITH the flow. The flow now exists
        (`features/account/account-deletion.service.ts`), so the row is back.

        IT IS NOT ROLE-GATED, and that is the opposite treatment from the plan
        row above. Plan is hidden from anyone who cannot bill, because a
        surface that cannot act is noise. Deletion is different in both
        directions: App Review guideline 5.1.1(v) requires every account that
        can be created to be deletable from inside the app, and a
        guardian-managed learner who arrives here is owed the reason and the
        destination rather than a missing row they would read as their own
        fault. `DeleteAccountContent` renders the child's version; this row
        only opens the door.
      */}
      <FadeIn delay={320}>
        <Card {...cardLook({ className: 'gap-stack' })}>
          <View className="gap-1">
            <Text variant="heading">Account</Text>
            <Text variant="caption" tone="muted">
              Delete your account and everything Moyo holds for it.
            </Text>
          </View>
          <View className="flex-row gap-stack">
            <Button
              {...buttonLook({ variant: 'outline' })}
              title="Delete account"
              onPress={() => router.push('/account/delete')}
            />
          </View>
        </Card>
      </FadeIn>
    </View>
  );
}
