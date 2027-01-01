'use client';
import { Platform } from 'react-native';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import { View, Text } from './tw';
import { allowedDay, dayKey, pickerDate, type CalendarDatePickerProps } from './CalendarDatePicker.types';
export type { CalendarDatePickerProps } from './CalendarDatePicker.types';
export function CalendarDatePicker({ value,onChange,label,min,max,disabled,testID,accentColor,colorScheme }: CalendarDatePickerProps) {
  const date=pickerDate(value);
  if (!date || disabled) return <Text accessibilityLabel={label} accessibilityState={{disabled:true}}>{value}</Text>;
  return <View className="w-full gap-1">
    <Text className="text-sm font-medium text-text">{label}</Text>
    <DateTimePicker value={date} mode="date" presentation="inline" display={Platform.OS==='ios'?'inline':'default'}
      minimumDate={min?pickerDate(min):undefined} maximumDate={max?pickerDate(max):undefined}
      accentColor={accentColor} themeVariant={colorScheme} testID={testID}
      onValueChange={(_event,next)=>{const day=dayKey(next);if(day!==value&&allowedDay(day,min,max))onChange(day);}} />
  </View>;
}
