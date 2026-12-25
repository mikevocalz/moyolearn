import { Stack } from 'expo-router';
import { useAppSession } from '@acme/app';
import { RoleScope } from '@acme/app/components';
import { ShellHeader } from '../../components/ShellHeader';

/**
 * The org-staff companion shell (doc 36 §3.4 — web-first; mobile carries the
 * day's operations). All four §3.4 tabs are real: the Safety tab was held back
 * until an incident-queue surface existed rather than pointed at Inbox, and
 * `SafetyQueueScreen` is that surface (route-audit-36.md recorded the gap).
 */
export default function OrgShell() {
  const { activeContext } = useAppSession();
  const isOrg = activeContext.kind === 'owner' || activeContext.kind === 'staff';

  return (
    <RoleScope role="org" className="flex-1">
      <Stack
        screenOptions={{
          header: ({ navigation, back }) => (
            <ShellHeader
              titles={{}}
              fallback="Moyo Ops"
              /* `back` is defined only on a pushed route, so the wordmark
                 yields to the chevron exactly where the platform expects an
                 exit — never on a tab root. */
              canGoBack={back !== undefined}
              onBack={navigation.goBack}
            />
          ),
        }}
      >
        <Stack.Protected guard={isOrg}>
          <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </RoleScope>
  );
}
