'use client';
// Dev-only persona switcher — a QA hatch, never production.
//
// This reproduces the old fixture persona picker so QA and design can still
// open any shell or onboarding flow without a real account.
//
// Two gates, both required. The welcome screen `require`s this module only
// inside a `__DEV__` branch, so a release bundle does not contain it; and the
// component itself renders nothing unless the build is a dev build in mock
// mode, so a dev build pointed at the live server cannot overwrite a real
// session with a fixture. It has no route of its own: `/onboarding/dev` was a
// URL any release build answered, and it is deleted.
// SOT: docs/pack/09-screens-first-build-order.md §2
// SOT-KEYWORDS: dev persona switch qa fixture onboarding role release guard
import { useState } from 'react';
import { useRouter } from 'solito/navigation';
import { View, Span as TWText, Heading } from '@acme/ui/html';
import { PressScale, buttonLook } from '../../components';
import { Button } from '@nyc-tron/ui/components/Button';
import { Check } from '@acme/app/components/icons';
import { getAuthMode, isDevBuild } from '../../providers/session/auth-mode';
import { useSessionStore } from '../../providers/session/store';
import { PERSONAS } from '../../fixtures/personas';
import { onboardingPath } from './flow/flow';

/** True only where a fixture identity is an honest thing to boot. */
export function isDevPersonaSwitchAvailable(): boolean {
  return isDevBuild() && getAuthMode() !== 'live';
}

export function DevPersonaSwitch() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const setPersona = useSessionStore((s) => s.setPersona);
  const router = useRouter();

  if (!isDevPersonaSwitchAvailable()) return null;

  const selected = PERSONAS.find((p) => p.id === selectedId);

  const apply = () => {
    if (!selected) return;
    setPersona({
      id: selected.id,
      name: selected.name,
      kind: selected.kind,
      gradeBand: selected.gradeBand,
      memberships: selected.memberships,
    });
    router.push(onboardingPath(selected.kind));
  };

  return (
    <View className="gap-stack">
      <View className="gap-0.5">
        <Heading level={2} size="title" className="text-danger">
          Development only
        </Heading>
        <TWText className="text-body text-text">
          For QA and design review.
        </TWText>
      </View>
      <View className="gap-element">
        {PERSONAS.map((persona) => (
          <PressScale
            key={persona.id}
            className={`w-full rounded-card border-2 p-4 ${
              selectedId === persona.id
                ? 'border-border bg-primary shadow-card'
                : 'border-border bg-surface-raised'
            }`}
            outerClassName="w-full"
            onPress={() => setSelectedId(persona.id)}
            aria-label={persona.name}
            aria-selected={selectedId === persona.id}
          >
            <View className="flex-row items-center justify-between">
              <View className="gap-0.5">
                <TWText
                  className={`text-base font-semibold ${
                    selectedId === persona.id ? 'text-on-primary' : 'text-text'
                  }`}
                >
                  {persona.name}
                </TWText>
                <TWText
                  className={
                    selectedId === persona.id ? 'text-on-primary/80' : 'text-text-muted'
                  }
                >
                  {persona.kind === 'learner'
                    ? `Learner · ${persona.gradeBand ?? 'child'}`
                    : `${persona.kind.charAt(0).toUpperCase() + persona.kind.slice(1)}`}
                </TWText>
              </View>
              {selectedId === persona.id ? (
                <Check size={18} className="text-on-primary" />
              ) : null}
            </View>
          </PressScale>
        ))}
      </View>
      <Button
        {...buttonLook({ fullWidth: true, disabled: !selected })}
        title="Start as this persona"
        onPress={apply}
        disabled={!selected}
      />
    </View>
  );
}
