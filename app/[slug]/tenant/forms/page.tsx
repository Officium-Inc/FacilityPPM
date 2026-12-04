import { notFound } from 'next/navigation'
import { can } from '@/lib/authz/permissions'
import { loadTemplatesForCompany } from '@/lib/forms/server'
import { isOverdue, tenantSection, type FormOrigin, type FormStatus } from '@/lib/forms/status'
import { getTenantPortalContext } from '@/lib/tenant'
import TenantFormsClient, { type TenantFormRow, type TenantTemplateRow } from './TenantFormsClient'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ tab?: string }>
}

const LIST_COLUMNS: string =
  'id, template_id, origin, status, control_no, due_at, work_order_id, requested_by_name, revision, seen_at, submitted_at, decided_at, created_at, updated_at'

/** The tenant's Forms (D38): forms to start, requested by the property, drafts, submitted and approved. */
export default async function TenantFormsPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { tab } = await searchParams
  const context = await getTenantPortalContext(slug)
  const { actor, service, property } = context
  if (!can(actor, 'forms.view') || !actor.companyId) notFound()

  const [templates, { data: rows }] = await Promise.all([
    loadTemplatesForCompany(service, property.id, actor.companyId),
    service
      .from('form_submissions')
      .select(LIST_COLUMNS)
      .eq('property_id', property.id)
      .eq('company_id', actor.companyId)
      .order('updated_at', { ascending: false })
      .limit(500),
  ])
  type Row = {
    id: string
    template_id: string
    origin: FormOrigin
    status: FormStatus
    control_no: string | null
    due_at: string | null
    work_order_id: string | null
    requested_by_name: string | null
    revision: number
    seen_at: string | null
    submitted_at: string | null
    decided_at: string | null
    updated_at: string
  }
  const submissions = (rows ?? []) as unknown as Row[]
  const templateIds = [...new Set(submissions.map((row) => row.template_id))]
  const workOrderIds = [...new Set(submissions.map((row) => row.work_order_id).filter((id): id is string => Boolean(id)))]
  const [{ data: names }, { data: workOrders }] = await Promise.all([
    templateIds.length ? service.from('form_templates').select('id, name').in('id', templateIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    workOrderIds.length ? service.from('work_orders').select('id, wo_number').in('id', workOrderIds) : Promise.resolve({ data: [] as Array<{ id: string; wo_number: string }> }),
  ])
  const templateName = new Map((names ?? []).map((row) => [row.id as string, row.name as string]))
  const woNumber = new Map((workOrders ?? []).map((row) => [row.id as string, row.wo_number as string]))

  const list: TenantFormRow[] = submissions.map((row) => ({
    id: row.id,
    name: templateName.get(row.template_id) ?? 'Form',
    origin: row.origin,
    status: row.status,
    section: tenantSection(row),
    controlNo: row.control_no,
    dueAt: row.due_at,
    overdue: isOverdue(row),
    workOrder: row.work_order_id ? { id: row.work_order_id, number: woNumber.get(row.work_order_id) ?? '' } : null,
    requestedBy: row.requested_by_name,
    seen: Boolean(row.seen_at),
    updatedAt: row.updated_at,
  }))
  const available: TenantTemplateRow[] = templates
    .filter((template) => template.tenant_can_start)
    .map((template) => ({ id: template.id, name: template.name, description: template.description, hasReference: Boolean(template.reference_pdf_url) }))

  return (
    <TenantFormsClient
      slug={slug}
      rows={list}
      templates={available}
      canSubmit={can(actor, 'forms.submit')}
      initialTab={tab === 'requested' || tab === 'drafts' || tab === 'submitted' || tab === 'approved' ? tab : list.some((row) => row.section === 'requested') ? 'requested' : 'available'}
    />
  )
}
