'use client';
import { ScrollView, View, Container } from '@acme/ui/html';
import { ProfileContent } from './profile-content';

export function ProfileScreen() {
  return (
    <View className="flex-1 bg-surface">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        <Container width="detail" className="py-4 pb-48">
          <ProfileContent />
        </Container>
      </ScrollView>
    </View>
  );
}
