'use client'

import MonthCalendar from './MonthCalendar'

interface PpmCalendarProps {
  dueDates: string[] // ISO date strings
}

/** The Admin dashboard's PPM calendar: days with scheduled planned maintenance. */
export default function PpmCalendar({ dueDates }: PpmCalendarProps) {
  return (
    <MonthCalendar
      title="PPM Calendar"
      legend="Days with scheduled PPM"
      events={dueDates.map((date) => ({ date: date.slice(0, 10), label: 'Scheduled PPM' }))}
    />
  )
}
