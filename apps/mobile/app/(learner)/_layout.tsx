import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { preloadNatalie, useAppSession } from '@acme/app';
import { Dial, RoleScope } from '@acme/app/components';
import { ShellHeader } from '../../components/ShellHeader';

/**
 * The learner shell — its own navigator tree (doc 36 §2). Every screen sits
 * inside the guard: under `Stack.Protected` semantics a guarded route is not
 * merely hidden — it is unreachable by deep link and purged from history when
 * the role flips, which is what makes §4.4's silent drop work: a guardian
 * incident link opened on this shell matches nothing, falls to +not-found, and
 * dies without a permission toast at a child.
 */
const TITLES: Record<string, string> = {
  '/tutor': 'Natalie',
  '/plan': 'My Plan',
};

export const unstable_settings = {
  /* Cross-context pushes (e.g. `/plan` from a tab) rebuild this navigator's
     state; without an initial route the pushed screen is the stack's only
     entry and hardware back exits the app. */
  initialRouteName: '(tabs)',
};

export default function LearnerShell() {
  const { activeContext } = useAppSession();
  const isLearner = activeContext.kind === 'learner';

  /*
    SHE IS PARSED BEFORE SHE IS ASKED FOR (ADR-114). The tutor screen is one
    tap from every learner tab, and the body's fetch + parse + texture decode
    is the JS-thread cost that used to sit between that tap and her first
    frame. Started here, once, the moment a learner enters the shell; a no-op
    with the 3D flag off.
  */
  useEffect(() => {
    if (isLearner) preloadNatalie();
  }, [isLearner]);

  /*
    THE HOT DIAL, which this shell had never switched on.

    `<Dial>` defaults to Cool by design (doc 02 Addendum A.3 — a surface opts
    INTO warmth), and doc 02 §5.3 assigns Hot to learner and family surfaces and
    Cool to ops. Nothing in the learner tree ever opted in, so every child screen
    rendered at OPS density: body 15px instead of 17, label 13 instead of 15,
    caption 12 instead of 13, plus the tighter insets and radii. The band system
    exists precisely so a young learner gets larger type, and it was inert here —
    the same shape as the `text-on-header` bug, a mechanism that reads correctly
    and reaches nothing.

    It wraps the whole shell rather than the content, so the tab bar and rail
    labels scale with it too; the chrome tokens cascade the same way `RoleScope`
    already does.
  */
  return (
    <RoleScope role="learner" className="flex-1">
    <Dial temperature="hot" className="flex-1">
    <Stack
      screenOptions={{
        header: ({ navigation, back }) => (
          <ShellHeader
            titles={TITLES}
            fallback="Moyo"
            /* `back` is defined only on a pushed route, so the wordmark
               yields to the chevron exactly where the platform expects an
               exit — never on a tab root. */
            canGoBack={back !== undefined}
            onBack={navigation.goBack}
          />
        ),
      }}
    >
      <Stack.Protected guard={isLearner}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* The live session draws its own SessionToolbar — a lesson is a
            bounded place, not a chromed page (doc 07). */}
        <Stack.Screen name="tutor" options={{ headerShown: false }} />
        {/*
          THE SPATIAL BOARD IS DECLARED, NOT MERELY PRESENT.

          `Stack.Protected` does not guard a directory — it collects the
          `Stack.Screen` NAMES under a falsy guard and removes those from the
          navigator (`useSortedScreens`), leaving every other file route in the
          group reachable. So an undeclared `tutor-xr.tsx` sat inside
          `(learner)/` and was protected by nothing: a child's board, openable
          by deep link under any role, and still in history after the role
          flipped. Being in the folder is not the guard; this line is.

          `headerShown: false` for the reason the route's own header gives — a
          navigation bar floating in front of a headset is chrome from the wrong
          medium.
        */}
        <Stack.Screen name="tutor-xr" options={{ headerShown: false }} />
        <Stack.Screen name="plan" />
        <Stack.Screen name="science-lab" />
        <Stack.Screen name="chemistry-lab" />
      </Stack.Protected>
    </Stack>
    </Dial>
    </RoleScope>
  );
}
