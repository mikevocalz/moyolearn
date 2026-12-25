// Plan screen — Native fork.
// Platform forks exist so shared code never branches on Platform.OS at runtime.
// SOT: docs/pack/04-screen-briefs.md §S8
// SOT-KEYWORDS: plan screen feature native

import { ScrollView, View, Container } from '@acme/ui/html';
import { PlanContent } from './plan-content';

export function PlanScreen() {
  return (
    <View className="flex-1 bg-surface">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        <Container width="detail" className="py-4 pb-48">
          <PlanContent />
        </Container>
      </ScrollView>
    </View>
  );
}
