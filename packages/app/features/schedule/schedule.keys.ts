/** Schedule query-key factory: the single source of truth for calendar cache keys. */
export const scheduleKeys = {
  all: ['org-schedule'] as const,
  /** Every view (day and week) of one calendar date in one time zone. */
  date: (date: string, timeZone: string) => [...scheduleKeys.all, date, timeZone] as const,
  /** One view of a calendar date. */
  view: (date: string, timeZone: string, view: 'day' | 'week' = 'day') =>
    [...scheduleKeys.date(date, timeZone), view] as const,
};
