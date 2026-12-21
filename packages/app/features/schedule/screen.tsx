'use client';
import { Schedule } from './Schedule.tsx';
import { View, Text } from '@acme/ui/tw';
import { Button } from '@acme/ui';
import { useScheduleDay } from './use-schedule-day.ts';
import { useNow } from './use-now.ts';
import type { Slot } from './slots.ts';
import { useScheduleStore } from './store.ts';

/**
 * Schedule screen — the Solito anchor. Renders the calendar against demo data;
 * swap `DEMO_DAY` for a query once a backing collection exists.
 */
export interface ScheduleScreenProps {
  /** Opens the new-booking sheet. Wired by the route, which owns navigation. */
  onNewBooking?: () => void;
  /** Fill the parent — set by the split view, whose pane is the constraint. */
  fill?: boolean;
}

export function ScheduleScreen({ onNewBooking, fill }: ScheduleScreenProps = {}) {
  const setPendingSlot = useScheduleStore((state) => state.setPendingSlot);
  const now = useNow();
  const selectedDate = useScheduleStore((state) => state.selectedDate);
  const view = useScheduleStore((state) => state.view);
  const selectDate = useScheduleStore((state) => state.selectDate);
  const clearMoves = useScheduleStore((state) => state.clearMoves);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  const selected = selectedDate ? new Date(selectedDate) : new Date();
  const dateKey = [
    selected.getFullYear(),
    String(selected.getMonth() + 1).padStart(2, '0'),
    String(selected.getDate()).padStart(2, '0'),
  ].join('-');
  const { day, loading, error, retry } = useScheduleDay(dateKey, timeZone, view);

  const handleBook = (slot: Slot) => {
    setPendingSlot(slot.start.toISOString());
    onNewBooking?.();
  };

  if (!day) {
    return (
      <View className="flex-1 items-center justify-center gap-3 p-6">
        <Text className="text-base font-semibold text-text">
          {loading ? 'Loading your calendar…' : 'Calendar unavailable'}
        </Text>
        {error ? (
          <>
            <Text className="text-sm text-text-muted">We couldn't load this organization's schedule.</Text>
            <Button title="Try again" variant="outline" onPress={retry} />
          </>
        ) : null}
      </View>
    );
  }

  return (
    <Schedule
      day={day}
      onDateChange={(date) => { clearMoves(); selectDate(date.toISOString()); }}
      now={now}
      onBook={handleBook}
      onNewBooking={onNewBooking}
      fill={fill}
    />
  );
}
