import type { CalendarEvent } from '@/components/dashboard/MonthCalendar'
import { can } from '@/lib/authz/permissions'
import { formatPeso } from '@/lib/costing'
import { isDueSoon, loadTenantHomeForms, type TenantHomeForms } from '@/lib/forms/tenant-home'
import {
  getLatestEstimateTotals,
  getTenantServiceRequests,
  rowsOf,
  toTenantRequestListItem,
  type TenantPortalContext,
} from '@/lib/tenant'
import { countTenantRequests, tenantRequestsHref, type TenantRequestListItem } from '@/lib/tenant-requests'
import { phtDate } from '@/lib/time'
import { formatPHT } from '@/lib/utils'

/** The Tenant Portal Home's side cards (D35): what needs the tenant, costs, active requests and upcoming dates. */

export interface HomeAttentionItem {
  id: string
  title: string
  detail: string
  href: string
  tone: 'amber' | 'red' | 'sky'
}

export interface HomeCostItem {
  id: string
  number: string
  description: string | null
  total: number | null
  href: string
}

export interface HomeUpcomingItem {
  id: string
  /** `YYYY-MM-DD` (PHT). */
  date: string
  label: string
  detail: string
  href: string
}

export interface TenantHomeData {
  attention: HomeAttentionItem[]
  approvals: { costApprovals: number; signOffs: number; href: string }
  costs: { items: HomeCostItem[]; total: number; href: string }
  active: { count: number; waiting: number; recent: TenantRequestListItem[]; href: string }
  upcoming: HomeUpcomingItem[]
  calendar: CalendarEvent[]
  /** Tenant forms (D38); null when the role has no forms access. */
  forms: TenantHomeForms | null
}

const CLOSED = ['completed', 'cancelled', 'signed']

export async function loadTenantHome(context: TenantPortalContext, slug: string): Promise<TenantHomeData> {
  const companyId = context.actor.companyId
  const [requests, forms] = await Promise.all([
    getTenantServiceRequests(context),
    companyId && can(context.actor, 'forms.view') ? loadTenantHomeForms(context.service, slug, context.property.id, companyId) : Promise.resolve(null),
  ])
  const items = requests.map((row) => toTenantRequestListItem(slug, row))
  const counts = countTenantRequests(requests)
  const waiting = items.filter((item) => item.action !== null)
  const costItems = waiting.filter((item) => item.action === 'cost_approval')
  const totals = await getLatestEstimateTotals(context, costItems.map((item) => item.id))

  const attention: HomeAttentionItem[] = waiting.map((item) =>
    item.action === 'cost_approval'
      ? {
          id: `cost-${item.id}`,
          title: 'Approve a cost estimate',
          detail: `${item.number}${totals.has(item.id) ? ` · ${formatPeso(totals.get(item.id) as number)}` : ''}${item.description ? ` · ${item.description}` : ''}`,
          href: item.href,
          tone: 'amber',
        }
      : {
          id: `signoff-${item.id}`,
          title: 'Sign off completed work',
          detail: `${item.number}${item.description ? ` · ${item.description}` : ''}`,
          href: item.href,
          tone: 'sky',
        }
  )

  // Forms the company must fill in or revise: overdue and nearly due first
  for (const item of forms?.actionable ?? []) {
    attention.push({
      id: `form-${item.id}`,
      title: item.status === 'returned' ? 'Revise a returned form' : 'Fill in a requested form',
      detail: `${item.name}${item.dueAt ? ` · ${item.overdue ? 'overdue since' : 'due'} ${formatPHT(item.dueAt)}` : ''}`,
      href: item.href,
      tone: item.overdue || isDueSoon(item.dueAt) ? 'red' : 'amber',
    })
  }
  attention.sort((a, b) => (a.tone === 'red' ? 0 : 1) - (b.tone === 'red' ? 0 : 1))

  const costs: HomeCostItem[] = costItems.map((item) => ({
    id: item.id,
    number: item.number,
    description: item.description,
    total: totals.get(item.id) ?? null,
    href: item.href,
  }))

  const activeRows = requests.filter((row) => !CLOSED.includes(row.status))
  const active = activeRows.map((row) => toTenantRequestListItem(slug, row))

  // Dates ahead on the company's open requests: work scheduled or due
  const today = phtDate()
  const upcoming: HomeUpcomingItem[] = []
  if (context.actor.companyId) {
    const { data } = await context.service
      .from('work_orders')
      .select('id, wo_number, status, due_date, scheduled_date, work_order_reports!work_order_reports_work_order_id_fkey(fault_description)')
      .eq('property_id', context.property.id)
      .eq('company_id', context.actor.companyId)
      .eq('type', 'reactive')
      .not('status', 'in', `(${CLOSED.join(',')})`)
      .or(`due_date.gte.${today},scheduled_date.gte.${today}`)
      .limit(50)
    type Row = { id: string; wo_number: string; due_date: string | null; scheduled_date: string | null; work_order_reports: unknown }
    for (const row of (data ?? []) as Row[]) {
      const description = rowsOf(row.work_order_reports as { fault_description?: string | null } | null)[0]?.fault_description?.trim() ?? ''
      const href = `/${slug}/tenant/service-requests/${row.id}`
      if (row.scheduled_date && row.scheduled_date >= today) {
        upcoming.push({ id: `${row.id}-scheduled`, date: row.scheduled_date, label: `${row.wo_number} scheduled`, detail: description, href })
      }
      if (row.due_date && row.due_date >= today && row.due_date !== row.scheduled_date) {
        upcoming.push({ id: `${row.id}-due`, date: row.due_date, label: `${row.wo_number} due`, detail: description, href })
      }
    }
  }
  for (const item of forms?.dates ?? []) upcoming.push({ id: item.id, date: item.date, label: item.label, detail: item.detail, href: item.href })
  upcoming.sort((a, b) => a.date.localeCompare(b.date))
  const formDateIds = new Set((forms?.dates ?? []).filter((item) => item.kind === 'deadline').map((item) => item.id))

  return {
    attention,
    approvals: {
      costApprovals: costItems.length,
      signOffs: waiting.length - costItems.length,
      href: tenantRequestsHref(slug, 'for-my-approval'),
    },
    costs: { items: costs, total: costs.reduce((sum, item) => sum + (item.total ?? 0), 0), href: tenantRequestsHref(slug, 'for-my-approval') },
    active: { count: counts.pending + counts['for-my-approval'], waiting: counts['for-my-approval'], recent: active.slice(0, 4), href: tenantRequestsHref(slug, 'pending') },
    upcoming: upcoming.slice(0, 6),
    calendar: upcoming.map((item) => ({ date: item.date, label: `${item.label}${item.detail ? ` — ${item.detail}` : ''}`, href: item.href, tone: formDateIds.has(item.id) ? ('amber' as const) : ('sky' as const) })),
    forms,
  }
}

/** "Monday, Dec 7" style label of a `YYYY-MM-DD` date. */
export function upcomingDateLabel(date: string) {
  return formatPHT(`${date}T00:00:00+08:00`)
}
