/**
 * Philippine time (UTC+8, no daylight saving) for date-time inputs: the browser's `datetime-local` value is
 * read and shown as PHT, whatever the device's time zone. Client-safe.
 */

const PHT_OFFSET_MS = 8 * 60 * 60 * 1000
const INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/** `2026-12-05T09:00` (PHT) → ISO instant, or null when the value is not a valid date-time. */
export function phtInputToIso(value: string | null | undefined): string | null {
  const match = INPUT_PATTERN.exec(value?.trim() ?? '')
  if (!match) return null
  const [, year, month, day, hour, minute] = match.map(Number)
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null
  const utc = Date.UTC(year, month - 1, day, hour, minute) - PHT_OFFSET_MS
  const date = new Date(utc)
  // Reject dates that rolled over (e.g. February 30)
  const back = new Date(utc + PHT_OFFSET_MS)
  if (back.getUTCDate() !== day || back.getUTCMonth() !== month - 1) return null
  return date.toISOString()
}

/** ISO instant → `2026-12-05T09:00` in PHT for a `datetime-local` input ('' for empty or invalid values). */
export function isoToPhtInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const time = Date.parse(iso)
  if (Number.isNaN(time)) return ''
  return new Date(time + PHT_OFFSET_MS).toISOString().slice(0, 16)
}

/** Midnight PHT of the day `date` falls on, as an ISO instant (for "today" counters). */
export function phtStartOfDay(date: Date = new Date()): string {
  const local = new Date(date.getTime() + PHT_OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - PHT_OFFSET_MS).toISOString()
}

/** The PHT calendar date (`YYYY-MM-DD`) of an instant. */
export function phtDate(date: Date | string = new Date()): string {
  const time = typeof date === 'string' ? Date.parse(date) : date.getTime()
  return new Date(time + PHT_OFFSET_MS).toISOString().slice(0, 10)
}
