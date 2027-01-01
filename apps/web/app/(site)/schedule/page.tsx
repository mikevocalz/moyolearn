'use client';

import { BookingForm, ScheduleScreen, useScheduleStore } from '@acme/app';
import { Dialog } from '@acme/ui';

// Web and mobile share the same persisted booking form. The web surface uses
// the kit's responsive dialog; native uses the detached Gorhom sheet.
export default function SchedulePage() {
  const bookingOpen = useScheduleStore((state) => state.bookingOpen);
  const openBooking = useScheduleStore((state) => state.openBooking);
  const closeBooking = useScheduleStore((state) => state.closeBooking);

  return (
    <>
      <ScheduleScreen onNewBooking={openBooking} />
      <Dialog
        open={bookingOpen}
        onClose={closeBooking}
        title="Create a session"
        description="Choose an instructor, learner and an available time."
        className="max-h-[90vh] max-w-3xl overflow-y-auto"
      >
        <BookingForm onDone={closeBooking} />
      </Dialog>
    </>
  );
}
