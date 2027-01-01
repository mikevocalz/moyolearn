// Onboarding screen — Native fork.
// Platform forks exist so shared code never branches on Platform.OS at runtime.
// SOT: docs/pack/04-screen-briefs.md §S14
// SOT-KEYWORDS: onboarding screen feature native

import { ScrollView, Container } from '@acme/ui/html';
import { SafeArea } from '../../components';
import { PublicEntryContent } from './public-entry-content';

export function OnboardingScreen() {
  return (
    <SafeArea edges={['top']} className="flex-1 bg-surface">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        <Container width="detail" className="py-4 pb-48">
          <PublicEntryContent />
        </Container>
      </ScrollView>
    </SafeArea>
  );
}
