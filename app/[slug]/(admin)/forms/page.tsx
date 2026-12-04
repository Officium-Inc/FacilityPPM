import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { applySubmissionScope } from '@/lib/authz/records'
import { loadFloorsAndCompanies } from '@/lib/floors'
import { ensureBuiltinTemplates, loadReviewers } from '@/lib/forms/server'
import { isFormStatus, isOverdue, isUnseen, type FormOrigin, type FormStatus } from '@/lib/forms/status'
import FormSubmissionsClient, { type SubmissionFilters, type SubmissionListRow } from './FormSubmissionsClient'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | undefined>>
}

const PAGE_SIZE = 25
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
// Plain strings keep supabase-js from inferring row types (TS2589 on the shared query builder)
const LIST_COLUMNS: string =
  'id, template_id, company_id, work_order_id, reviewer_id, origin, status, revision, control_no, due_at, submitted_at, seen_at, seen_by_name, decided_at, requested_by_name, updated_at'
const COUNT_COLUMNS: string = 'id'

interface ListRow {
  id: string
  template_id: string
  company_id: string
  work_order_id: string | null
  reviewer_id: string | null
  origin: FormOrigin
  status: FormStatus
  revision: number
  control_no: string | null
  due_at: string | null
  submitted_at: string | null
  seen_at: string | null
  seen_by_name: string | null
  decided_at: string | null
  requested_by_name: string | null
  updated_at: string
}

function uuid(value: string | undefined) {
  return value && UUID.test(value) ? value : ''
}

function parseFilters(raw: Record<string, string | undefined>): SubmissionFilters {
  return {
    status: isFormStatus(raw.status) ? raw.status : '',
    seen: raw.seen === 'seen' || raw.seen === 'unseen' ? raw.seen : '',
    company: uuid(raw.company),
    floor: uuid(raw.floor),
    form: uuid(raw.form),
    origin: raw.origin === 'tenant' || raw.origin === 'requested' ? raw.origin : '',
    reviewer: raw.reviewer === 'me' || raw.reviewer === 'none' ? raw.reviewer : uuid(raw.reviewer),
    due: raw.due === 'overdue' || raw.due === 'week' || raw.due === 'set' ? raw.due : '',
    from: raw.from && DATE.test(raw.from) ? raw.from : '',
    to: raw.to && DATE.test(raw.to) ? raw.to : '',
    wo: uuid(raw.wo),
    q: (raw.q ?? '').trim().slice(0, 60),
  }
}

/** Form Submissions (D38): every staff-visible form of the property in the viewer's scope, with review cards. */
export default async function FormSubmissionsPage({ params, searchParams }: Props) {
  const { slug } = await params
  const raw = await searchParams
  const filters = parseFilters(raw)
  const page = Math.max(1, Math.min(1000, Number.parseInt(raw.page ?? '1', 10) || 1))
  const { service, property, actor } = await requirePage(slug, 'forms.view')
  if (can(actor, 'forms.manage')) await ensureBuiltinTemplates(service, property.id)

  const engineerId = actor.kind === 'member' ? actor.engineerId : null
  const now = new Date()
  const nowIso = now.toISOString()

  // Floor → the companies on it now; work order search by number
  const [{ floors, companies }, { data: templateRows }, reviewers, matchedOrders] = await Promise.all([
    loadFloorsAndCompanies(service, property.id),
    service.from('form_templates').select('id, name, archived_at').eq('property_id', property.id).order('sort_order').order('name'),
    loadReviewers(service, property.id),
    filters.q
      ? service.from('work_orders').select('id').eq('property_id', property.id).ilike('wo_number', `%${filters.q.replace(/[%_,()]/g, '')}%`).limit(50)
      : Promise.resolve({ data: [] as Array<{ id: string }> }),
  ])
  const floorCompanyIds = filters.floor ? companies.filter((company) => company.floors.some((floor) => floor.id === filters.floor)).map((company) => company.id) : null

  // Every query starts from the property and the viewer's scope (staff never see tenant drafts)
  const scoped = () => applySubmissionScope(service.from('form_submissions').select(COUNT_COLUMNS, { count: 'exact', head: true }).eq('property_id', property.id), actor)
  const countQueries = {
    total: scoped(),
    unseen: scoped()?.eq('status', 'pending').is('seen_at', null),
    pending: scoped()?.eq('status', 'pending'),
    approved: scoped()?.eq('status', 'approved'),
    returned: scoped()?.eq('status', 'returned'),
    rejected: scoped()?.eq('status', 'rejected'),
    overdue: scoped()?.in('status', ['draft', 'returned']).lt('due_at', nowIso),
  }

  let list = applySubmissionScope(service.from('form_submissions').select(LIST_COLUMNS, { count: 'exact' }).eq('property_id', property.id), actor)
  if (list) {
    if (filters.status) list = list.eq('status', filters.status)
    if (filters.seen === 'unseen') list = list.eq('status', 'pending').is('seen_at', null)
    if (filters.seen === 'seen') list = list.not('seen_at', 'is', null)
    if (filters.company) list = list.eq('company_id', filters.company)
    if (floorCompanyIds) list = list.in('company_id', floorCompanyIds.length ? floorCompanyIds : ['00000000-0000-0000-0000-000000000000'])
    if (filters.form) list = list.eq('template_id', filters.form)
    if (filters.origin) list = list.eq('origin', filters.origin)
    if (filters.reviewer === 'me') list = list.eq('reviewer_id', engineerId ?? '00000000-0000-0000-0000-000000000000')
    else if (filters.reviewer === 'none') list = list.is('reviewer_id', null)
    else if (filters.reviewer) list = list.eq('reviewer_id', filters.reviewer)
    if (filters.due === 'overdue') list = list.in('status', ['draft', 'returned']).lt('due_at', nowIso)
    if (filters.due === 'week') list = list.in('status', ['draft', 'returned']).gte('due_at', nowIso).lt('due_at', new Date(now.getTime() + 7 * 86_400_000).toISOString())
    if (filters.due === 'set') list = list.not('due_at', 'is', null)
    if (filters.from) list = list.gte('submitted_at', `${filters.from}T00:00:00+08:00`)
    if (filters.to) list = list.lt('submitted_at', new Date(Date.parse(`${filters.to}T00:00:00+08:00`) + 86_400_000).toISOString())
    if (filters.wo) list = list.eq('work_order_id', filters.wo)
    if (filters.q) {
      const term = filters.q.replace(/[%_,()]/g, '')
      const orderIds = (matchedOrders.data ?? []).map((row) => row.id as string)
      list = list.or([`control_no.ilike.%${term}%`, ...(orderIds.length ? [`work_order_id.in.(${orderIds.join(',')})`] : [])].join(','))
    }
    list = list
      .order('updated_at', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  }

  const keys = Object.keys(countQueries) as Array<keyof typeof countQueries>
  const [listResult, ...countResults] = await Promise.all([
    list ?? Promise.resolve({ data: [], count: 0 }),
    ...keys.map((key) => countQueries[key] ?? Promise.resolve({ count: 0 })),
  ])
  const counts = Object.fromEntries(keys.map((key, index) => [key, (countResults[index] as { count: number | null }).count ?? 0])) as Record<keyof typeof countQueries, number>
  const rows = ((listResult as { data: unknown }).data ?? []) as ListRow[]
  const total = (listResult as { count: number | null }).count ?? 0

  const orderIds = [...new Set(rows.map((row) => row.work_order_id).filter((id): id is string => Boolean(id)))]
  const { data: orderRows } = orderIds.length
    ? await service.from('work_orders').select('id, wo_number').in('id', orderIds)
    : { data: [] as Array<{ id: string; wo_number: string }> }
  const orderNumbers = new Map((orderRows ?? []).map((row) => [row.id as string, row.wo_number as string]))
  const templateNames = new Map((templateRows ?? []).map((row) => [row.id as string, row.name as string]))
  const companyNames = new Map(companies.map((company) => [company.id, company.name]))
  const reviewerNames = new Map(reviewers.map((member) => [member.id, member.full_name]))

  const listRows: SubmissionListRow[] = rows.map((row) => ({
    id: row.id,
    form: templateNames.get(row.template_id) ?? 'Form',
    company: companyNames.get(row.company_id) ?? 'Company',
    status: row.status,
    origin: row.origin,
    controlNo: row.control_no,
    revision: row.revision,
    dueAt: row.due_at,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at,
    seenAt: row.seen_at,
    seenBy: row.seen_by_name,
    unseen: isUnseen(row),
    overdue: isOverdue(row, now),
    reviewer: row.reviewer_id ? reviewerNames.get(row.reviewer_id) ?? 'Former member' : null,
    requestedBy: row.requested_by_name,
    workOrder: row.work_order_id ? { id: row.work_order_id, number: orderNumbers.get(row.work_order_id) ?? 'Work order' } : null,
  }))

  return (
    <FormSubmissionsClient
      slug={slug}
      rows={listRows}
      counts={counts}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      filters={filters}
      options={{
        companies: companies.map((company) => ({ id: company.id, label: company.name })),
        floors: floors.map((floor) => ({ id: floor.id, label: floor.label })),
        forms: (templateRows ?? []).map((row) => ({ id: row.id as string, label: `${row.name as string}${row.archived_at ? ' (archived)' : ''}` })),
        reviewers: reviewers.map((member) => ({ id: member.id, label: member.full_name })),
      }}
      canReview={can(actor, 'forms.review')}
      canManageTemplates={can(actor, 'forms.manage')}
    />
  )
}
