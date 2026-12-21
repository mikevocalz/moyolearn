'use client';
import { useQuery } from '@tanstack/react-query';
import { getJson } from '../../core/api-fetch.ts';
import type { ScheduleDay, ScheduleEvent } from './model.ts';

type CalendarResponse = {
  day: Omit<ScheduleDay, 'dayStart' | 'events'> & {
    dayStart: string;
    events: Array<Omit<ScheduleEvent, 'start' | 'end'> & { start: string; end: string }>;
  };
};

export const scheduleDayQueryKey = (date: string, timeZone: string, view: 'day' | 'week' = 'day') =>
  ['org-schedule', date, timeZone, view] as const;

export function useScheduleDay(date: string, timeZone: string, view: 'day' | 'week' = 'day') {
  const query = useQuery({
    queryKey: scheduleDayQueryKey(date, timeZone, view),
    queryFn: async ({ signal }) => getJson<CalendarResponse>(
      `/api/ops/sessions/calendar?date=${encodeURIComponent(date)}&timeZone=${encodeURIComponent(timeZone)}&view=${view}`,
      signal,
    ),
    enabled: date.length === 10 && timeZone.length > 0,
    staleTime: 30_000,
  });
  const day: ScheduleDay | null = query.data ? {
    ...query.data.day,
    dayStart: new Date(query.data.day.dayStart),
    events: query.data.day.events.map((event) => ({
      ...event,
      start: new Date(event.start),
      end: new Date(event.end),
    })),
  } : null;
  return {
    day,
    loading: query.isPending,
    error: query.error,
    retry: () => { void query.refetch(); },
  };
}
