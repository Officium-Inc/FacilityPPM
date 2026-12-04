import type { SupabaseClient } from '@supabase/supabase-js'
import { KEY_PATTERN, type FormSchema } from './schema'
import { loadTemplateNames } from './server'
import { isOverdue, needsTenantAction, type FormOrigin, type FormStatus } from './status'
import { phtDate } from '@/lib/time'

/**
 * The tenant's forms on the Tenant Portal Home (D38): forms waiting for the company (requested or returned),
 * deadlines, and the dates of submitted and approved forms (elevator reservations, contractor works…). Server-only.
 */

export interface HomeFormItem {
  id: string
  name: string
  status: FormStatus
  statusLabel: string
  origin: FormOrigin
  dueAt: string | null
  overdue: boolean
  href: string
}

export interface HomeFormDate {
  id: string
  /** `YYYY-MM-DD` (PHT). */
  date: string
  label: string
  detail: string
  href: string
  kind: 'deadline' | 'event'
}

export interface TenantHomeForms {
  /** Forms the company must fill in or revise, deadlines first. */
  actionable: HomeFormItem[]
  /** Submitted, waiting for the property's review. */
  pending: number
  dates: HomeFormDate[]
  href: string
}

interface Row {
  id: string
  template_id: string
  version_id: string
  status: FormStatus
  origin: FormOrigin
  due_at: string | null
  control_no: string | null
}

const SOON_MS = 3 * 86_400_000

export async function loadTenantHomeForms(service: SupabaseClient, slug: string, propertyId: string, companyId: string): Promise<TenantHomeForms> {
  const href = `/${slug}/tenant/forms`
  const today = phtDate()
  const { data } = await service
    .from('form_submissions')
    .select('id, template_id, version_id, status, origin, due_at, control_no')
    .eq('property_id', propertyId)
    .eq('company_id', companyId)
    .in('status', ['draft', 'returned', 'pending', 'approved'])
    .order('updated_at', { ascending: false })
    .limit(200)
  const rows = (data ?? []) as Row[]
  const names = await loadTemplateNames(service, rows.map((row) => row.template_id))
  const now = new Date()
  const formHref = (id: string) => `${href}/${id}`

  const actionable: HomeFormItem[] = rows
    .filter(needsTenantAction)
    .map((row) => ({
      id: row.id,
      name: names.get(row.template_id) ?? 'Form',
      status: row.status,
      statusLabel: row.status === 'returned' ? 'Returned for revision' : 'Requested',
      origin: row.origin,
      dueAt: row.due_at,
      overdue: isOverdue(row, now),
      href: formHref(row.id),
    }))
    .sort((a, b) => (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999'))

  const dates: HomeFormDate[] = []
  for (const item of actionable) {
    if (!item.dueAt) continue
    const date = phtDate(item.dueAt)
    if (date < today && !item.overdue) continue
    dates.push({ id: `${item.id}-due`, date: date < today ? today : date, label: `${item.name} due`, detail: item.overdue ? 'Overdue' : item.statusLabel, href: item.href, kind: 'deadline' })
  }

  // Dates inside submitted and approved forms, per the form's calendar hint (e.g. the elevator reservation date)
  const dated = rows.filter((row) => row.status === 'approved' || row.status === 'pending')
  const versionIds = [...new Set(dated.map((row) => row.version_id))]
  if (versionIds.length) {
    const { data: versionRows } = await service.from('form_template_versions').select('id, calendar:schema->calendar').in('id', versionIds)
    const calendars = new Map<string, NonNullable<FormSchema['calendar']>>()
    for (const row of versionRows ?? []) {
      const calendar = row.calendar as FormSchema['calendar'] | null
      if (calendar && KEY_PATTERN.test(calendar.dateField) && (!calendar.endDateField || KEY_PATTERN.test(calendar.endDateField))) calendars.set(row.id as string, calendar)
    }
    const keys = [...new Set([...calendars.values()].flatMap((calendar) => [calendar.dateField, calendar.endDateField].filter((key): key is string => Boolean(key))))]
    const withCalendar = dated.filter((row) => calendars.has(row.version_id)).slice(0, 100)
    if (keys.length && withCalendar.length) {
      // Only the date answers, never the whole form (signatures are large)
      const columns = ['id', ...keys.map((key) => `${key}:data->>${key}`)].join(', ')
      const { data: valueRows } = await service.from('form_submissions').select(columns).in('id', withCalendar.map((row) => row.id))
      const values = new Map(((valueRows ?? []) as unknown as Array<Record<string, string | null>>).map((row) => [row.id as string, row]))
      for (const row of withCalendar) {
        const calendar = calendars.get(row.version_id)!
        const answers = values.get(row.id)
        const start = answers?.[calendar.dateField]
        if (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start)) continue
        const end = calendar.endDateField ? answers?.[calendar.endDateField] : null
        if ((end && /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : start) < today) continue
        dates.push({
          id: `${row.id}-event`,
          date: start < today ? today : start,
          label: calendar.label,
          detail: [names.get(row.template_id), row.control_no ? `No. ${row.control_no}` : null, row.status === 'pending' ? 'awaiting approval' : null, end && end !== start ? `until ${end}` : null]
            .filter(Boolean)
            .join(' · '),
          href: formHref(row.id),
          kind: 'event',
        })
      }
    }
  }

  return { actionable, pending: rows.filter((row) => row.status === 'pending').length, dates, href }
}

/** Whether a form's deadline is close enough to stand out (three days). */
export function isDueSoon(dueAt: string | null, now: Date = new Date()) {
  return Boolean(dueAt) && Date.parse(dueAt as string) - now.getTime() < SOON_MS
}

