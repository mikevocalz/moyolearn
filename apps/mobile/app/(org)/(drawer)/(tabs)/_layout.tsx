import { Tabs } from 'expo-router';
import { Bell, Calendar, LayoutGrid, Shield } from '@acme/app/components/icons';
import { ShellHeader } from '../../../../components/ShellHeader';
import {
  ShellPaneEdges,
  ShellTabBar,
  useShellNavigationPlacement,
  type ShellTabItem,
} from '../../../../components/ShellTabBar';

/**
 * Org companion tabs — doc 36 §3.4: Overview · Schedule · Inbox · Safety. The
 * primary action is today's exceptions, which is what Overview leads with.
 *
 * Safety is LAST and carries no badge. It is doc 31 §5.3's triage queue, and
 * §5.3 allows exactly one interrupt — unassigned S4 — which the screen states
 * as a banner it can explain. A count on the tab would put a number about
 * children's worst days in a staff member's peripheral vision all day, and it
 * could not say which kind of number it was.
 */
const ITEMS: ShellTabItem[] = [
  { name: 'overview', label: 'Overview', Icon: LayoutGrid },
  { name: 'schedule', label: 'Schedule', Icon: Calendar },
  { name: 'inbox', label: 'Inbox', Icon: Bell },
  { name: 'safety', label: 'Safety', Icon: Shield },
];

/*
  The drawer's list — empty today: every org destination already holds a
  rail slot, so nothing overflows and the footer menu button stays hidden.
  A future group-level stack route lands here.
*/
export const DRAWER_EXTRAS: ShellTabItem[] = [];

const TITLES: Record<string, string> = {
  '/overview': 'Overview',
  '/schedule': 'Schedule',
  '/inbox': 'Inbox',
  '/safety': 'Safety',
};

export const unstable_settings = {
  /* Seeded-state landing tab when a pushed route's rebuilt navigator state
     reseeds this tab set — see the guardian (tabs) layout. */
  initialRouteName: 'overview',
};

export default function OrgTabs() {
  // Doc 02 §2.1: bottom nav under 600dp, rail from 600 up.
  const navigationPlacement = useShellNavigationPlacement();
  return (
    <ShellPaneEdges>
    <Tabs
      screenOptions={{
        header: () => <ShellHeader titles={TITLES} fallback="Overview" />,
        tabBarPosition: navigationPlacement.position,
      }}
      tabBar={(props) => <ShellTabBar {...props} items={ITEMS} placement={navigationPlacement} railAlignment="top" hasOverflowDrawer={DRAWER_EXTRAS.length > 0} />}
    >
      <Tabs.Screen name="overview" options={{ title: 'Overview' }} />
      <Tabs.Screen name="schedule" options={{ title: 'Schedule' }} />
      <Tabs.Screen name="inbox" options={{ title: 'Inbox' }} />
      <Tabs.Screen name="safety" options={{ title: 'Safety' }} />
    </Tabs>
    </ShellPaneEdges>
  );
}
