'use client';
import { ScrollView, Container } from '@acme/ui/html';
import { SafeArea } from '../../components';
import { NotificationsContent } from './notifications-content';

export function NotificationsScreen({ title }: { readonly title?: string }) {
  return (
    <SafeArea edges={['top']} className="flex-1 bg-surface">
      <ScrollView className="flex-1" showsVerticalScrollIndicator={false}>
        <Container width="detail" className="py-4 pb-48">
          <NotificationsContent title={title} />
        </Container>
      </ScrollView>
    </SafeArea>
  );
}
