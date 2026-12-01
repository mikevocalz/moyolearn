'use client';
import { CalendarDatePicker } from '@acme/ui';
import { calendarDayKey as dayKey, calendarPickerDate as pickerDate } from '@acme/ui';
import type { MiniCalendarProps } from './MiniCalendar';
export type { MiniCalendarProps } from './MiniCalendar';
/** Native selector: the OS owns visible month navigation. Web retains Moyo's existing month grid. */
export function MiniCalendar({selected,onSelect,onMonthChange}:MiniCalendarProps) {
  return <CalendarDatePicker label="Schedule date" value={dayKey(selected)} onChange={day=>{
    const next=pickerDate(day); if(!next) return;
    onMonthChange(new Date(next.getFullYear(),next.getMonth(),1)); onSelect(next);
  }}/>;
}
