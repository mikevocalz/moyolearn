// The app bar for every routed screen — shells AND the root-level routes they
// push into (/settings, /editor-settings, the dev hatch). One component, one
// dialect: `bg-surface-header` with `text-on-surface-header`, one hairline
// border, no decorative accent strip, type tokens for the title. Because the
// fill and its ink are re-pointed together by `RoleScope`, every bar in a
// session is the same door's colour — which is the whole point of routing every
// screen's chrome through this file instead of letting a screen draw its own.
//
// Titles come from the path, not navigation options, for the reason the old
// header documented: a tab layout's options carry the group's name, never the
// focused tab's. Each shell passes its own title map.
//
// LEFT SLOT — brand at a tab root, BACK on a pushed route. A pushed screen
// whose left edge shows the wordmark reads as another tab root, and the only
// way out was the hardware gesture; the chevron is the one place the platform
// (and every comparator) looks for "return". Both variants are 40–44pt inside a
// `min-h-14` row, so the bar is EXACTLY the same height either way — a bar that
// grew or shrank on push would undo the cohesion this file exists to hold.
//
// RIGHT SLOT — the avatar, on every band. It opens the root-mounted
// `AccountSheet` (ADR-106: Profile/You as chrome, never a route push) for every
// role that has one, and FD-24's "Who's here?" switcher for K–2/3–5 learners.
//
// ADR-106 AMENDMENT (2026-09-02): ADR-106's band law read "every shell gets the
// avatar EXCEPT K–2/3–5 learners", and this file implemented it by rendering a
// blank spacer for those two bands. That reading conflated two different things
// — WHO may see the account sheet, and WHETHER the header has a right-hand
// control. The ADR's actual constraint is doc 36 §3.1's "no settings —
// guardian-side only", which is a rule about the sheet's CONTENTS, not about
// the anchor. So: the avatar now renders for every authed band, and the BAND
// PICKS WHAT IT OPENS.
//   · 6–8 / 9–12 learners and every adult role → `AccountSheet` (unchanged).
//   · K–2 / 3–5 learners → the FD-24 `SwitchProfileSheet` ("Who's here?").
// This keeps every ADR-106 guarantee: no setting, plan, billing or sign-out row
// is reachable by a young learner, because the switcher contains none of them —
// it is the family-device hand-off, which ADR-106 §Mechanics itself names as a
// separate mechanism with a separate threat model, and which the learner You
// screen already offers `young` unconditionally. What changes is that a child's
// bar is no longer the only bar in the product with a dead corner, and "this is
// me / how do I hand the tablet to my sister" is answerable from every screen
// rather than only from a You tab that K–2 does not have.
//
// Mobbin: Quizlet titled bar (mobbin.com/screens/d8bb66b8-7bae-4cc3-8241-7aab8e04be5a) ·
// Headway home header (mobbin.com/screens/b7fa7b42-bea8-4d9d-b89f-1042779ffb17) ·
// Duolingo ABC "Who's Learning?" (mobbin.com/screens/9d952a8b-7e1e-43a5-b034-041e84f78c49 —
// child profile switching as a first-class, unlocked affordance)
// SOT: docs/pack/36-role-navigation-flows.md §3.1 §3 §5 ·
//      docs/decisions/adr-106-account-sheet-is-profile-you.md ·
//      docs/38-front-door-and-flow.md §FD-24
// SOT-KEYWORDS: shell header app bar title role accent avatar cool chrome account sheet
//               back button switch profile band young child
import { usePathname } from 'expo-router';
import { useContext, useEffect } from 'react';
// Vendored copy, not @react-navigation/core: expo-router 58 ships its own
// react-navigation and the contexts must be the same objects the app's
// navigators provide (see use-pane-route-key.native.ts).
import { NavigationRouteContext } from 'expo-router/react-navigation';
import { SafeArea, MoyoLearnLogo, RoleScope, PaneToggle, usePaneControlsStore, usePaneEdges, avatarFrame } from '@acme/app/components';
import { Avatar } from '@nyc-tron/ui/components/content/Avatar';
import { Header, Pressable, Span, View } from '@acme/ui/html';
import { ChevronLeft } from '@acme/app/components/icons';
import { useHardwareEdgeColumn } from './ShellTabBar';
import {
  shellForRole,
  useAccountSheet,
  useAppSession,
  useIdentity,
  useSwitchProfileSheet,
} from '@acme/app';

/**
 * 32pt tall (~89pt wide at the mark's 2.77:1) inside the row's 56pt minimum,
 * 12pt of air above and below. It was 40, which set the bar's height itself
 * and read as oversized beside the title once the bar had a 44pt avatar and,
 * on the Duo, a rail against it. `min-h-14` holds the 56 whether the left slot
 * is the mark or the 44pt back target — change it and the bar starts jumping
 * between a tab root and its detail.
 */
const LOGO_HEIGHT = 32;

export interface ShellHeaderProps {
  titles: Record<string, string>;
  fallback: string;
  /**
   * Native-stack's `back` descriptor, reduced to a boolean by the caller. When
   * true the wordmark yields to a back chevron: the left edge of a pushed
   * screen belongs to "return", not to the brand.
   */
  canGoBack?: boolean;
  onBack?: () => void;
}

export function ShellHeader({ titles, fallback, canGoBack = false, onBack }: ShellHeaderProps) {
  const pathname = usePathname() ?? '/';
  const { name: profileName } = useIdentity();
  const { activeContext } = useAppSession();
  const openAccountSheet = useAccountSheet((state) => state.openSheet);
  const openSwitchSheet = useSwitchProfileSheet((state) => state.openSheet);

  // Same band read + teen fallback as the learner tabs layout and the account
  // sheet, so header, tab bar and sheet can never disagree about the band.
  const band = activeContext.gradeBand ?? 'teen';
  const isYoungLearner =
    activeContext.kind === 'learner' && (band === 'young' || band === 'child');
  // Anon has no identity to anchor and no device to hand over — the one state
  // that still renders a spacer.
  const showAvatar = activeContext.kind !== 'anon';
  const onAvatarPress = isYoungLearner ? openSwitchSheet : openAccountSheet;
  const avatarLabel = isYoungLearner ? "You — who's here?" : 'Your profile';

  /*
    THE DOOR, scoped HERE rather than inherited from the shell.

    Every shell layout already wraps its navigator in `<RoleScope>`, and the
    `.role-*` scope is what re-points `--color-surface-header` and its ink to
    that door's pastel (doc 36 §5). It never reached this bar: a native-stack
    `header` is hoisted into react-native-screens' own header host, OUTSIDE the
    React Native subtree the RoleScope View wraps, so the custom properties did
    not cascade into it and every bar in the product resolved the UNSCOPED
    default — which happens to be the learner lavender. That is why a guardian
    and a teacher were both looking at the learner's bar while their tab bars,
    which are ordinary children of the navigator, carried the right hue: one
    product, one door, two colours on screen at once.

    Reading the role from the session rather than taking it as a prop is safe
    and is the point: each shell is behind a `Stack.Protected` guard on exactly
    this value, so shell and session can never disagree — and the root-level
    routes (/settings, /editor-settings, the dev hatch), which have no shell
    above them at all, get their door from the same line instead of needing a
    second header component.
  */
  const role = shellForRole(activeContext.kind) ?? 'learner';

  /*
    8pt trailing gutter, not 16, when the trailing edge is a hardware column
    (iPhone Duo's camera column, where the tab rail now lives): the avatar
    should sit against the camera, not a full gutter away from it. The rail
    owns that edge, so the header must not ALSO take the `right` inset —
    measured on the Duo, `SafeArea` still padded the full 84 inside the scene
    and pushed the avatar to the middle of the bar.
  */
  /*
    Only where the RAIL owns that edge — which `ShellPaneEdges` states by
    dropping `right` — not wherever the inset exists. This header is also the
    Stack header on pushed and tab-less routes, where no rail is mounted and
    the avatar would otherwise sit inside the empty camera column.
  */
  const column = useHardwareEdgeColumn();
  const paneEdges = usePaneEdges();
  const railOwnsEdge = column > 0 && !paneEdges.includes('right');

  /*
    THE PANE TOGGLES LIVE HERE, not in the pane chrome. A mounted AdaptivePanes
    host publishes which toggles exist (`pane-controls.store`) under its screen's
    own `route.key`, and this bar — the registered consumer — draws the same
    `PaneToggle`s the in-pane row used to draw, beside the avatar where every
    other shell control already is. Headers render inside the screen's
    NavigationProvider, so this bar's NavigationRouteContext IS the host's —
    comparing keys shows the controls on exactly the screen that owns them,
    and a blurred screen's mounted entry can never leak into another bar.

    Mounting marks this bar a consumer — the host reads it and skips its own
    in-pane row, the same "one mount site per control" rule `paneControls={false}`
    encodes in TutorStage. Refcounted, not boolean: every screen descriptor owns
    a header instance and blurred ones stay mounted, so unmounting one bar must
    not unregister the consumer for the rest.
  */
  const headerRoute = useContext(NavigationRouteContext);
  const paneControls = usePaneControlsStore((state) =>
    headerRoute ? (state.entries[headerRoute.key] ?? null) : null,
  );
  const showPaneControls = paneControls !== null;
  useEffect(() => {
    usePaneControlsStore.setState((state) => ({
      headerConsumers: state.headerConsumers + 1,
    }));
    return () => {
      usePaneControlsStore.setState((state) => ({
        headerConsumers: Math.max(0, state.headerConsumers - 1),
      }));
    };
  }, []);

  return (
    <RoleScope role={role}>
    {/*
      `left` and `right` too, not only `top`. iPhone Duo reserves horizontal
      space for the camera and system controls, and Apple documents the two
      sides as often asymmetric — so the avatar at the trailing edge sat under
      the camera. The insets are padding on this wrapper, which is why the fill
      and the bottom rule live HERE: they paint the wrapper's full width while
      the controls inside stay in the usable region.
    */}
    <SafeArea
      edges={railOwnsEdge ? ['top', 'left'] : ['top', 'left', 'right']}
      className="border-b-2 border-on-surface-header bg-surface-header"
    >
      <Header
        className={`min-h-14 flex-row items-center gap-stack bg-surface-header py-1 ${
          railOwnsEdge ? 'pl-4 pr-2' : 'px-4'
        }`}
      >
        {canGoBack ? (
          <Pressable
            aria-label="Back"
            role="button"
            className="min-h-target-adult min-w-11 items-center justify-center rounded-md active:opacity-70"
            onPress={onBack}
          >
            {/* The chevron takes the bar's ink, not a muted tone: it is the
                screen's primary exit, and the same `on-surface-header` pair the
                title uses is the only ink verified against this fill. */}
            <ChevronLeft size={24} className="text-on-surface-header" />
          </Pressable>
        ) : (
          /*
            The brand sits at the left edge, the same `MoyoLearnLogo` the web
            site header uses — one logo component across both platforms, so the
            mark can never drift between them.
          */
          /* Air on the mark's left, and 30pt between it and the title: at the
             bar's full height the wordmark otherwise sits flush to the edge and
             hard against the title beside it. */
          <View className="pl-1 pr-brand-clear">
            {/* ALWAYS the full-colour mark. The logo's inks are fixed brand
                property — no scheme, surface, or contrast problem is solved by
                recolouring it. If the mark does not read on a bar, the BAR is
                wrong; change the chrome behind it, never the logo. */}
            <MoyoLearnLogo height={LOGO_HEIGHT} accessibilityLabel="Moyo Learn" />
          </View>
        )}
        {/*
          `text-on-surface-header`, not `text-on-header`: the token is named for
          the fill it rides, so the class exists, the scheme flips with the bar,
          and check-contrast measures the pair. The old spelling had no
          `--color-on-header` behind it, fell through to the tw wrapper's
          `text-body-default` (= `--color-text`), and painted the title in the
          BODY colour — white on a lavender bar on any night-mode phone.
        */}
        {/* Left-aligned beside the mark, not centred: the logo now anchors the
            bar's left edge, and a centred title between it and the avatar reads
            as a third, competing element. */}
        <Span className="flex-1 text-title-lg font-bold text-on-surface-header" numberOfLines={1}>
          {titles[pathname] ?? fallback}
        </Span>
        {/*
          The registered host's toggles — the same controls the in-pane row
          drew, moved to the bar. Icon-only: they stand beside the avatar, and
          a labelled pair this close to the title would crowd it.
        */}
        {showPaneControls ? (
          <View className="flex-row items-center gap-element">
            <PaneToggle pane="primary" columnCount={paneControls.columnCount} />
            {paneControls.columnCount === 2 ? (
              <PaneToggle pane="supplementary" columnCount={paneControls.columnCount} />
            ) : null}
            {paneControls.inspector ? (
              <PaneToggle pane="inspector" columnCount={paneControls.columnCount} />
            ) : null}
          </View>
        ) : null}
        {showAvatar ? (
          <Pressable
            aria-label={avatarLabel}
            role="button"
            className="min-h-target-adult min-w-11 items-center justify-center active:opacity-80"
            onPress={onAvatarPress}
          >
            {/* `md` (44), not `sm` (32): the bar is 56 tall with a 40pt wordmark
                opposite, and a 32 avatar read as an afterthought beside it. 44
                also means the mark IS the target rather than a small mark
                floating inside a larger invisible one. */}
            <Avatar rounded={false} className={avatarFrame} name={profileName} size="md" />
          </Pressable>
        ) : (
          <View className="min-w-11" />
        )}
      </Header>
    </SafeArea>
    </RoleScope>
  );
}
