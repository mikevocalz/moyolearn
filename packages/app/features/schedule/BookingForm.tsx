'use client';
import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { View, Text } from '@acme/ui/tw';
import { Section } from '@acme/ui/primitives';
import { Button, Container, notify, SegmentedControl, useAppForm, useFormStore } from '@acme/ui';
import { API_URL } from '../../core/api-url.ts';
import { useScheduleDay } from './use-schedule-day.ts';
import { scheduleKeys } from './schedule.keys.ts';
import { slotsForResource } from './slots.ts';
import { formatTime } from './format.ts';
import { useScheduleStore } from './store.ts';

const SLOT_GROUPS = ['Morning', 'Afternoon'] as const;

function partOfDay(instant: Date, timeZone: string): (typeof SLOT_GROUPS)[number] {
  const hour = Number.parseInt(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(instant),
    10,
  );
  return hour < 12 ? 'Morning' : 'Afternoon';
}

function localDateKey(value: Date): string {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, '0'),
    String(value.getDate()).padStart(2, '0'),
  ].join('-');
}

export interface BookingFormProps {
  /** Called after a successful persisted create, or when the user cancels. */
  onDone: () => void;
}

/** Server-backed appointment creation. The database trigger is the final overlap guard. */
export function BookingForm({ onDone }: BookingFormProps) {
  const selectedDate = useScheduleStore((state) => state.selectedDate);
  const pendingSlot = useScheduleStore((state) => state.pendingSlot);
  const clearPendingSlot = useScheduleStore((state) => state.clearPendingSlot);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  const date = selectedDate ? new Date(selectedDate) : new Date();
  const dateKey = localDateKey(date);
  const { day, loading, error, retry } = useScheduleDay(dateKey, timeZone);
  const queryClient = useQueryClient();

  const createBooking = useMutation({
    mutationFn: async (input: {
      tutorAuthId: string;
      learner: string;
      subject: string;
      scheduledAt: string;
      endsAt: string;
      mode: 'virtual' | 'in-person';
      joinUrl?: string;
      room?: string;
    }) => {
      const response = await fetch(`${API_URL}/api/ops/sessions`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? `Booking failed (HTTP ${response.status})`);
      }
      return response.json() as Promise<{ session: { id: string } }>;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: scheduleKeys.date(dateKey, timeZone) });
    },
  });

  const form = useAppForm({
    defaultValues: {
      learner: '',
      subject: '',
      resourceId: '',
      slot: pendingSlot ?? '',
      mode: 'virtual' as 'virtual' | 'in-person',
      joinUrl: '',
      room: '',
    },
    onSubmit: async ({ value }) => {
      if (!day || !value.slot || !value.resourceId) {
        notify.error('Choose an instructor and available time before creating the booking.');
        return;
      }
      if (value.mode === 'virtual') {
        try {
          if (new URL(value.joinUrl.trim()).protocol !== 'https:') throw new Error();
        } catch {
          notify.error('Enter a valid HTTPS meeting link.');
          return;
        }
      } else if (!value.room.trim()) {
        notify.error('Enter the room or location for this in-person session.');
        return;
      }
      const start = new Date(value.slot);
      try {
        await createBooking.mutateAsync({
          tutorAuthId: value.resourceId,
          learner: value.learner.trim(),
          subject: value.subject.trim(),
          scheduledAt: start.toISOString(),
          endsAt: new Date(start.getTime() + 30 * 60_000).toISOString(),
          mode: value.mode,
          ...(value.mode === 'virtual' ? { joinUrl: value.joinUrl.trim() } : { room: value.room.trim() }),
        });
        clearPendingSlot();
        notify.success('Booking created', {
          description: `${value.learner.trim()} · ${formatTime(start, day.timeZone)}`,
        });
        onDone();
      } catch (submitError) {
        notify.error('Booking not created', {
          description: submitError instanceof Error ? submitError.message : 'Try again.',
        });
      }
    },
  });

  const resourceId = useFormStore(form.store, (state) => state.values.resourceId);
  const selectedSlot = useFormStore(form.store, (state) => state.values.slot);
  const mode = useFormStore(form.store, (state) => state.values.mode);

  useEffect(() => {
    const first = day?.resources[0];
    if (!day || !first) return;
    if (!day.resources.some((resource) => resource.id === resourceId)) {
      form.setFieldValue('resourceId', first.id);
      form.setFieldValue('slot', '');
    }
  }, [day, form, resourceId]);

  useEffect(() => {
    if (pendingSlot) form.setFieldValue('slot', pendingSlot);
  }, [pendingSlot, form]);

  const slots = day ? slotsForResource({
    dayStart: day.dayStart,
    startHour: day.startHour,
    endHour: day.endHour,
    events: day.events,
    resourceId,
  }).filter((slot) => slot.available && slot.start.getTime() > Date.now()) : [];

  if (!day) {
    return (
      <Container width="detail" className="flex-1 px-6 pb-10 pt-3">
        <View className="gap-4">
          <Text className="font-display text-xl text-text">New booking</Text>
          <Text className="text-sm text-text-muted">
            {loading ? 'Loading your organization calendar…' : 'The calendar could not be loaded.'}
          </Text>
          {error ? <Button title="Try again" variant="outline" onPress={retry} /> : null}
          <Button title="Cancel" variant="outline" onPress={() => { clearPendingSlot(); onDone(); }} />
        </View>
      </Container>
    );
  }

  return (
    <Container width="detail" className="flex-1 px-6 pb-10 pt-3">
      <View className="gap-7">
        <Section className="gap-1">
          <Text className="font-display text-xl text-text">New booking</Text>
          <Text className="text-sm text-text-muted">
            Create a 30-minute virtual lesson using your organization’s live availability.
          </Text>
        </Section>

        <form.AppField name="learner" validators={{
          onChange: ({ value }) => value.trim() ? undefined : 'Enter the learner name',
        }}>
          {(field) => <field.TextField label="Learner" placeholder="Learner name" />}
        </form.AppField>

        <form.AppField name="subject">
          {(field) => <field.TextField label="Subject" placeholder="Mathematics, reading…" />}
        </form.AppField>

        <Section className="gap-element">
          <Text className="text-sm font-medium text-text">Session type</Text>
          <SegmentedControl
            options={[{ value: 'virtual', label: 'Virtual' }, { value: 'in-person', label: 'In person' }]}
            value={mode}
            onChange={(value) => form.setFieldValue('mode', value as 'virtual' | 'in-person')}
          />
        </Section>

        {mode === 'virtual' ? (
          <form.AppField name="joinUrl">
            {(field) => <field.TextField label="Virtual meeting link" placeholder="https://…" autoCapitalize="none" />}
          </form.AppField>
        ) : (
          <form.AppField name="room">
            {(field) => <field.TextField label="Room or location" placeholder="Room 204" />}
          </form.AppField>
        )}

        <Section className="gap-element">
          <Text className="text-sm font-medium text-text">Instructor</Text>
          {day.resources.length === 0 ? (
            <Text className="text-sm text-text-muted">No scheduling staff are assigned to this organization yet.</Text>
          ) : (
            <View className="flex-row flex-wrap gap-element">
              {day.resources.map((resource) => {
                const active = resource.id === resourceId;
                return (
                  <View key={resource.id}>
                    <Button
                      variant={active ? 'primary' : 'outline'}
                      title={resource.name}
                      onPress={() => {
                        form.setFieldValue('resourceId', resource.id);
                        form.setFieldValue('slot', '');
                      }}
                      className="min-h-11"
                      aria-label={`Choose ${resource.name}`}
                    />
                  </View>
                );
              })}
            </View>
          )}
        </Section>

        <Section className="gap-stack">
          <View className="flex-row items-baseline justify-between">
            <Text className="text-sm font-medium text-text">Available times</Text>
            <Text className="text-xs text-text-muted">30 min each</Text>
          </View>
          {slots.length === 0 ? (
            <Text className="text-sm text-text-muted">
              No available times for this instructor on the selected date. Choose another instructor or date.
            </Text>
          ) : (
            SLOT_GROUPS.map((group) => {
              const inGroup = slots.filter((slot) => partOfDay(slot.start, day.timeZone) === group);
              if (inGroup.length === 0) return null;
              return (
                <View key={group} className="gap-element">
                  <Text className="text-xs font-semibold uppercase text-text-muted">{group}</Text>
                  <View className="flex-row flex-wrap gap-element">
                    {inGroup.map((slot) => {
                      const iso = slot.start.toISOString();
                      const active = iso === selectedSlot;
                      return (
                        <Button
                          key={iso}
                          title={formatTime(slot.start, day.timeZone)}
                          variant={active ? 'primary' : 'outline'}
                          onPress={() => form.setFieldValue('slot', iso)}
                          className="min-h-11"
                        />
                      );
                    })}
                  </View>
                </View>
              );
            })
          )}
        </Section>

        <View className="flex-row gap-stack border-t-2 border-border/20 pt-5">
          <Button variant="outline" title="Cancel" onPress={() => { clearPendingSlot(); onDone(); }} className="flex-1" />
          <form.AppForm>
            <form.SubmitButton title={createBooking.isPending ? 'Creating…' : 'Create booking'} className="flex-[2]" />
          </form.AppForm>
        </View>
      </View>
    </Container>
  );
}
