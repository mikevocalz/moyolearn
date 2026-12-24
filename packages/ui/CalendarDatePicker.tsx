'use client';
import { allowedDay, type CalendarDatePickerProps } from './CalendarDatePicker.types';
export type { CalendarDatePickerProps } from './CalendarDatePicker.types';
export function CalendarDatePicker({value,onChange,label,min,max,disabled,testID}:CalendarDatePickerProps){
  return <label className="flex flex-col gap-1 text-sm text-text">{label}
    <input type="date" value={value} min={min} max={max} disabled={disabled} data-testid={testID}
      className="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
      onChange={e=>{const day=e.currentTarget.value;if(day!==value&&allowedDay(day,min,max))onChange(day);}}/>
  </label>;
}
