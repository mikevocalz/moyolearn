'use client';
import { View, Span, Pressable, Section, Container } from '@acme/ui/html';
import { notify, avatarFrame, buttonLook } from '../../components';
import { useAppForm, useFormStore } from '@nyc-tron/ui/components/forms/app-form';
import { Avatar } from '@nyc-tron/ui/components/content/Avatar';
import { Button } from '@nyc-tron/ui/components/Button';
import { DEMO_DAY, DEMO_RESOURCES } from './fixtures.ts';
import { slotsForResource } from './slots.ts';
import { formatTime } from './format.ts';
import { useScheduleStore } from './store.ts';
import { NotesEditor } from './NotesEditor.tsx';
// Extensionless on purpose — the picker is extension-forked, and naming the
// anchor file directly would pin every platform to the web build.
import { pickNoteImage } from './pick-note-image';

export interface BookingFormProps {
  /** Opens editor settings. Supplied by the route, which owns navigation. */
  onOpenEditorSettings?: () => void;
  /** Called after a successful submit so the host can dismiss the sheet. */
  onDone: () => void;
}

/**
 * New-booking form.
 *
 * TanStack Form via the kit's `useAppForm` — form state lives in TanStack's own
 * store, never React state, per the repo rule.
 *
 * Instructor and time are CHIPS, not selects. Two reasons, and the first is
 * functional: the kit's Select renders a non-interactive View+Text on native
 * (primitives/dom.native.tsx), so a select here could not be operated at all —
 * it showed the raw resource id and an empty time. Chips are also the app's
 * established active-state grammar (black-on-yellow), so the choices are
 * visible rather than remembered, which is the whole point of a booking form.
 */
const SLOT_GROUPS = ['Morning', 'Afternoon'] as const;

/** Which half of the day a slot falls in, in the calendar's zone. */
function partOfDay(instant: Date, timeZone: string): (typeof SLOT_GROUPS)[number] {
  const hour = Number.parseInt(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(
      instant,
    ),
    10,
  );
  return hour < 12 ? 'Morning' : 'Afternoon';
}

export function BookingForm({ onDone, onOpenEditorSettings }: BookingFormProps) {
  const moveEvent = useScheduleStore((state) => state.moveEvent);
  const selectEvent = useScheduleStore((state) => state.selectEvent);

  const form = useAppForm({
    defaultValues: {
      title: '',
      resourceId: DEMO_RESOURCES[0]?.id ?? '',
      slot: '',
      notes: '',
    },
    onSubmit: async ({ value }) => {
      // Persistence stays DEFERRED, now by decision rather than by absence:
      // ADR-110 landed the `sessions` collection this submit would write, but
      // recorded this form's write path as a non-goal — the instructor chips
      // and slot list below run entirely on DEMO_RESOURCES/DEMO_DAY, so a real
      // create would post demo resource ids into a real calendar, and the
      // write path is where doc 28 §5's zero-double-booking invariant must
      // land. Until a scheduling surface reads real org tutors and
      // availability, the new slot is recorded as an override and selected —
      // the same path the grid and the slot list already read.
      if (value.slot) {
        const start = new Date(value.slot);
        moveEvent(`booking-${start.toISOString()}`, {
          start,
          end: new Date(start.getTime() + 30 * 60_000),
          resourceId: value.resourceId,
        });
        selectEvent(value.slot);
        // The sheet closes on submit, so without this the booking is created
        // with no acknowledgement at all — the user is returned to the grid and
        // has to hunt for the slot to know it worked.
        notify.success('Booking created', {
          description: `${value.title || 'Untitled'} · ${formatTime(start, DEMO_DAY.timeZone)}`,
        });
      }
      onDone();
    },
  });

  // Subscribed, not snapshotted. Reading `form.state.values` directly does not
  // re-render on change, so tapping a chip set the value but the selection
  // never appeared — the chips looked unselectable.
  const resourceId = useFormStore(form.store, (state) => state.values.resourceId);
  const selectedSlot = useFormStore(form.store, (state) => state.values.slot);

  const slots = slotsForResource({
    dayStart: DEMO_DAY.dayStart,
    startHour: DEMO_DAY.startHour,
    endHour: DEMO_DAY.endHour,
    events: DEMO_DAY.events,
    resourceId,
  }).filter((slot) => slot.available);

  return (
    // Sheet shell caps at max-w-3xl (content-detail = 48rem) and centres.
    <Container width="detail" className="flex-1 px-6 pb-10 pt-3">
      {/* One cap only. A second, narrower container used to sit here and
          squeezed the content to 38rem, which forced the notes toolbar to wrap
          mid-row. Sections are spaced far enough apart to read as groups. */}
      <View className="gap-7">
      <Section className="gap-1">
        <Span className="font-display text-xl text-text">New booking</Span>
        <Span className="text-sm text-text-muted">
          Pick who is teaching and when. You can add notes after.
        </Span>
      </Section>

      <form.AppField
        name="title"
        validators={{
          onChange: ({ value }) => (value.trim() ? undefined : 'Give the booking a name'),
        }}
      >
        {(field) => <field.TextField id="bookingform-what-is-it" label="What is it?" placeholder="Theory lesson" />}
      </form.AppField>

      <Section className="gap-element">
        <Span className="text-sm font-medium text-text">Instructor</Span>
        <View className="flex-row flex-wrap gap-element">
          {DEMO_RESOURCES.map((resource) => {
            const active = resource.id === resourceId;
            return (
              <Pressable
                key={resource.id}
                onPress={() => {
                  form.setFieldValue('resourceId', resource.id);
                  // Their free slots differ, so a stale time would be wrong.
                  form.setFieldValue('slot', '');
                }}
                accessibilityState={{ selected: active }}
                className={`flex-row items-center gap-element rounded-md border-2 border-border px-2.5 py-1.5 ${
                  active ? 'bg-primary' : 'bg-surface'
                }`}
              >
                <Avatar rounded={false} className={avatarFrame} size="sm" name={resource.name} />
                <Span
                  className={`text-sm font-medium ${active ? 'text-on-primary' : 'text-text'}`}
                >
                  {resource.name}
                </Span>
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section className="gap-stack">
        <View className="flex-row items-baseline justify-between">
          <Span className="text-sm font-medium text-text">Available times</Span>
          {/* Duration stated ONCE here instead of repeated in every chip — the
              chips then only carry the start time, which is the part that
              actually differs and the part being scanned. */}
          <Span className="text-xs text-text-muted">30 min each</Span>
        </View>

        {slots.length === 0 ? (
          <Span className="text-sm text-text-muted">
            Fully booked today. Try another instructor.
          </Span>
        ) : (
          SLOT_GROUPS.map((group) => {
            const inGroup = slots.filter(
              (slot) => partOfDay(slot.start, DEMO_DAY.timeZone) === group,
            );
            if (inGroup.length === 0) return null;

            return (
              <View key={group} className="gap-element">
                {/* Chunked into morning/afternoon so the eye scans a short
                    list twice instead of one undifferentiated block of ten. */}
                <Span className="text-xs font-semibold uppercase text-text-muted">
                  {group}
                </Span>
                <View className="flex-row flex-wrap gap-element">
                  {inGroup.map((slot) => {
                    const iso = slot.start.toISOString();
                    const active = iso === selectedSlot;
                    return (
                      <Pressable
                        key={iso}
                        onPress={() => form.setFieldValue('slot', iso)}
                        accessibilityLabel={formatTime(slot.start, DEMO_DAY.timeZone)}
                        accessibilityState={{ selected: active }}
                        // w-28 keeps every chip the same width so they form a
                        // grid rather than a ragged wrap; py-3 clears the 44dp
                        // minimum touch target the previous py-1.5 missed.
                        className={`w-28 items-center rounded-md border-2 border-border py-3 ${
                          active ? 'bg-primary' : 'bg-surface'
                        }`}
                      >
                        <Span
                          className={`text-base font-semibold ${
                            active ? 'text-on-primary' : 'text-text'
                          }`}
                        >
                          {formatTime(slot.start, DEMO_DAY.timeZone)}
                        </Span>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })
        )}
      </Section>

      <form.AppField name="notes">
        {(field) => (
          <NotesEditor
            label="Notes"
            placeholder="Anything to prepare?"
            onChangeHtml={field.handleChange}
            onPickImage={pickNoteImage}
            onOpenSettings={onOpenEditorSettings}
          />
        )}
      </form.AppField>

      {/* Cancel sits beside Create so there is an explicit exit, not just a
          swipe-down. Secondary weight, so it never competes with the action. */}
      <View className="flex-row gap-stack border-t-2 border-border/20 pt-5">
        <Button {...buttonLook({ variant: 'outline', className: 'flex-1' })} title="Cancel" onPress={onDone} />
        <form.AppForm>
          <form.SubmitButton {...buttonLook({ className: 'flex-[2]' })} title="Create booking" />
        </form.AppForm>
      </View>
      </View>
    </Container>
  );
}
