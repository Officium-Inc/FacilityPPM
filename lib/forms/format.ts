import { formatCentavos, pricingTotals } from './pricing'
import type { FormField, FormValue } from './schema'

/** Display formatting of form values (PDFs, review pages). Pure, client-safe. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** `2026-12-05` → `05 Dec 2026`. */
export function formatFormDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  const [year, month, day] = value.split('-').map(Number)
  return `${String(day).padStart(2, '0')} ${MONTHS[month - 1] ?? ''} ${year}`
}

/** `2026-12-05` → `Saturday`. */
export function formatWeekday(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  return WEEKDAYS[new Date(`${value}T00:00:00Z`).getUTCDay()] ?? ''
}

/** `13:30` → `1:30 PM`. */
export function formatFormTime(value: unknown) {
  if (typeof value !== 'string' || !/^\d{2}:\d{2}$/.test(value)) return ''
  const [hour, minute] = value.split(':').map(Number)
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
}

/** `2026-12-05T13:30` → `05 Dec 2026, 1:30 PM`. */
export function formatFormDateTime(value: unknown) {
  if (typeof value !== 'string' || value.length < 16) return ''
  return `${formatFormDate(value.slice(0, 10))}, ${formatFormTime(value.slice(11, 16))}`
}

/** A field's value as text (tables and signatures are shown differently). */
export function formatFormValue(field: FormField, value: FormValue | undefined): string {
  if (value === null || value === undefined) return ''
  switch (field.type) {
    case 'date':
      return formatFormDate(value)
    case 'time':
      return formatFormTime(value)
    case 'datetime':
      return formatFormDateTime(value)
    case 'yes_no':
      return value === 'yes' ? 'Yes' : value === 'no' ? 'No' : ''
    case 'checkbox':
      return value === true ? 'Yes' : 'No'
    case 'select':
      return field.options.find((option) => option.value === value)?.label ?? ''
    case 'number':
      return typeof value === 'number' ? String(value) : String(value ?? '')
    case 'signature':
      return value ? 'Signed' : ''
    case 'table':
      return Array.isArray(value) ? `${value.length} row${value.length === 1 ? '' : 's'}` : ''
    case 'pricing':
      return `Total ${formatCentavos(pricingTotals(field, value).total)}`
    default:
      return typeof value === 'string' ? value : ''
  }
}
