'use client';
import { ScrollView, View, Container } from '@acme/ui/html';
import { SettingsContent } from './settings-content';

export function SettingsScreen() {
  return (
    <View className="flex-1 bg-surface">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        <Container width="detail" className="py-4 pb-48">
          <SettingsContent />
        </Container>
      </ScrollView>
    </View>
  );
}
