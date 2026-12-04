'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { addMonths, eachDayOfInterval, endOfMonth, format, getDay, startOfMonth, subMonths } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export type CalendarTone = 'green' | 'amber' | 'sky' | 'red'

export interface CalendarEvent {
  /** Calendar date, `YYYY-MM-DD`. */
  date: string
  label: string
  href?: string
  tone?: CalendarTone
}

const DOT: Record<CalendarTone, string> = {
  green: 'bg-green-600',
  amber: 'bg-amber-500',
  sky: 'bg-sky-500',
  red: 'bg-red-500',
}

/**
 * A compact month calendar with events. Days with events are marked; choosing one lists its events (links when
 * they have one). Used by the Admin dashboard (PPM) and the Tenant Portal Home.
 */
export default function MonthCalendar({
  title,
  events,
  legend,
  className,
}: {
  title: string
  events: CalendarEvent[]
  /** Explains the marked days, shown under the grid when the month has events. */
  legend?: string
  className?: string
}) {
  const [current, setCurrent] = useState(new Date())
  const [selected, setSelected] = useState<string | null>(null)

  const start = startOfMonth(current)
  const days = eachDayOfInterval({ start, end: endOfMonth(current) })
  const byDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const event of events) map.set(event.date, [...(map.get(event.date) ?? []), event])
    return map
  }, [events])
  const today = format(new Date(), 'yyyy-MM-dd')
  const monthKey = format(current, 'yyyy-MM')
  const monthHasEvents = events.some((event) => event.date.startsWith(monthKey))
  const selectedEvents = selected ? byDate.get(selected) ?? [] : []

  return (
    <div className={cn('rounded-xl border border-gray-200 bg-white p-5', className)}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setCurrent(subMonths(current, 1))} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Previous month">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[100px] text-center text-sm font-medium text-gray-700">{format(current, 'MMMM yyyy')}</span>
          <button type="button" onClick={() => setCurrent(addMonths(current, 1))} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label="Next month">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mb-1 grid grid-cols-7">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
          <div key={day} className="py-1 text-center text-xs font-medium text-gray-400">
            {day}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-y-1">
        {Array.from({ length: getDay(start) }).map((_, index) => (
          <div key={`empty-${index}`} />
        ))}
        {days.map((day) => {
          const key = format(day, 'yyyy-MM-dd')
          const dayEvents = byDate.get(key) ?? []
          const has = dayEvents.length > 0
          const isToday = key === today
          const tone = dayEvents[0]?.tone ?? 'green'
          return (
            <button
              key={key}
              type="button"
              disabled={!has}
              onClick={() => setSelected(selected === key ? null : key)}
              title={has ? dayEvents.map((event) => event.label).join('\n') : undefined}
              aria-label={has ? `${format(day, 'MMMM d')}: ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}` : format(day, 'MMMM d')}
              aria-pressed={has ? selected === key : undefined}
              className={cn(
                'relative mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs transition-colors',
                isToday && !has && 'bg-green-100 font-semibold text-green-700',
                has && cn(DOT[tone], 'font-semibold text-white hover:opacity-90'),
                has && selected === key && 'ring-2 ring-offset-1 ring-gray-400',
                !isToday && !has && 'text-gray-600'
              )}
            >
              {format(day, 'd')}
            </button>
          )
        })}
      </div>

      {selected && selectedEvents.length > 0 ? (
        <ul className="mt-3 space-y-1.5 border-t border-gray-100 pt-3">
          {selectedEvents.map((event, index) => (
            <li key={index} className="flex items-start gap-2 text-xs">
              <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', DOT[event.tone ?? 'green'])} aria-hidden="true" />
              {event.href ? (
                <Link href={event.href} className="text-gray-700 hover:text-green-700 hover:underline">
                  {event.label}
                </Link>
              ) : (
                <span className="text-gray-700">{event.label}</span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        legend &&
        monthHasEvents && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-gray-400">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-green-600" />
            {legend}
          </p>
        )
      )}
    </div>
  )
}
