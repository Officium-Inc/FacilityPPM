import { notFound } from 'next/navigation'
import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { applySubmissionScope, applyWorkOrderScope } from '@/lib/authz/records'
import { loadTemplateNames } from '@/lib/forms/server'
import { isOverdue, type FormStatus } from '@/lib/forms/status'
import { companySetupStatus } from '@/lib/company-profile'
import { loadCompanyProfile } from '@/lib/company-profile-server'
import { describeAuditEntry } from '@/lib/provider/audit-labels'
import { formatPHT, formatPHTDateTime } from '@/lib/utils'
import type { UnitType, WorkOrderStatus } from '@/types'
import { unitLocation } from '@/lib/structure-labels'
import CompanyDetailClient, { type CompanyActivity, type CompanyForm, type CompanyMember, type CompanyOccupancy, type CompanyRequest } from './CompanyDetailClient'

interface Props {
  params: Promise<{ slug: string; companyId: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// A plain string (not a literal type) keeps supabase-js from inferring the row shape at compile time
const REQUEST_COLUMNS: string =
  'id, wo_number, status, type, created_at, floors(label), work_order_reports!work_order_reports_work_order_id_fkey(fault_description)'

const FORM_COLUMNS: string = 'id, template_id, status, control_no, submitted_at, due_at, updated_at'

function one<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null
}

/** One tenant company (D34): profile, contacts, floors, users, active requests and its activity. */
export default async function CompanyPage({ params }: Props) {
  const { slug, companyId } = await params
  const { service, property, actor } = await requirePage(slug, 'floors.view')
  if (!UUID.test(companyId)) notFound()

  const profile = await loadCompanyProfile(service, property.id, companyId)
  if (!profile) notFound()
  const { company, contacts } = profile

  const canViewRequests = can(actor, 'workRequest.view')
  const canViewAudit = can(actor, 'audit.view')

  // Scope a plain query first (as the other list pages do), then narrow it; the base query is its own variable
  // because inferring the builder type inside the call is too deep for the compiler
  const requestsBase = service
    .from('work_orders')
    .select(REQUEST_COLUMNS)
    .eq('property_id', property.id)
    .eq('company_id', companyId)
  const scopedRequests = canViewRequests ? applyWorkOrderScope(requestsBase, actor) : null
  const requestQuery = scopedRequests
    ? scopedRequests.not('status', 'in', '(completed,cancelled)').order('created_at', { ascending: false }).limit(25)
    : null

  // The company's forms the viewer may see (D38: never the company's unsent drafts)
  const canViewForms = can(actor, 'forms.view')
  const formsScoped = canViewForms
    ? applySubmissionScope(service.from('form_submissions').select(FORM_COLUMNS).eq('property_id', property.id).eq('company_id', companyId), actor)
    : null
  const formsQuery = formsScoped ? formsScoped.order('updated_at', { ascending: false }).limit(15) : null

  const [{ data: occupancyRows }, { data: memberRows }, requests, { data: auditRows }, { data: formRows }] = await Promise.all([
    service
      .from('unit_occupancies')
      .select('id, starts_on, ends_on, unit:units(label, unit_type, floor:floors(label))')
      .eq('property_id', property.id)
      .eq('company_id', companyId)
      .order('starts_on', { ascending: false }),
    service
      .from('engineers')
      .select('id, full_name, email, phone, is_active, company_id, property_role:property_roles(name, portal)')
      .eq('property_id', property.id)
      .or(`company_id.eq.${companyId},company_id.is.null`)
      .order('full_name'),
    requestQuery ?? Promise.resolve({ data: [] as unknown[] }),
    canViewAudit
      ? service
          .from('audit_log')
          .select('id, action, metadata, created_at')
          .eq('property_id', property.id)
          .eq('entity_type', 'tenant_company')
          .eq('entity_id', companyId)
          .order('created_at', { ascending: false })
          .limit(20)
      : Promise.resolve({ data: [] as unknown[] }),
    formsQuery ?? Promise.resolve({ data: [] as unknown[] }),
  ])

  const occupancies: CompanyOccupancy[] = (occupancyRows ?? []).map((row) => ({
    id: row.id as string,
    // The leased unit with its floor (D39)
    floor: (() => {
      const unit = one(row.unit as { label: string; unit_type: UnitType; floor: unknown } | { label: string; unit_type: UnitType; floor: unknown }[] | null)
      return unit ? unitLocation(one(unit.floor as { label: string } | { label: string }[] | null)?.label, unit) ?? unit.label : 'Removed unit'
    })(),
    from: formatPHT(row.starts_on as string),
    to: row.ends_on ? formatPHT(row.ends_on as string) : null,
  }))

  // Tenant-portal members: the company's users, and unlinked tenant users who can be linked to it
  const tenantMembers = (memberRows ?? []).filter((row) => one(row.property_role as { portal?: string } | null)?.portal === 'tenant')
  const toMember = (row: (typeof tenantMembers)[number]): CompanyMember => ({
    id: row.id as string,
    name: row.full_name as string,
    email: row.email as string,
    phone: (row.phone as string | null) ?? null,
    role: one(row.property_role as { name?: string } | null)?.name ?? 'Tenant',
    isActive: row.is_active !== false,
  })
  const members = tenantMembers.filter((row) => row.company_id === companyId).map(toMember)
  const linkable = tenantMembers.filter((row) => !row.company_id && row.is_active !== false).map(toMember)

  type RequestRow = {
    id: string
    wo_number: string
    status: WorkOrderStatus
    type: string
    created_at: string
    floors: { label: string } | { label: string }[] | null
    work_order_reports: { fault_description: string | null } | { fault_description: string | null }[] | null
  }
  const activeRequests: CompanyRequest[] = ((requests.data ?? []) as RequestRow[]).map((row) => ({
    id: row.id,
    number: row.wo_number,
    status: row.status,
    type: row.type,
    floor: one(row.floors)?.label ?? null,
    description: one(row.work_order_reports)?.fault_description?.trim() || null,
    created: formatPHT(row.created_at),
  }))

  const activity: CompanyActivity[] = ((auditRows ?? []) as Array<{ id: string; action: string; metadata: Record<string, unknown> | null; created_at: string }>)
    .map((row) => ({
      id: row.id,
      text: describeAuditEntry({ action: row.action, metadata: row.metadata }),
      by: typeof row.metadata?.actor_name === 'string' ? (row.metadata.actor_name as string) : null,
      at: formatPHTDateTime(row.created_at),
    }))

  const formList = (formRows ?? []) as unknown as Array<{ id: string; template_id: string; status: FormStatus; control_no: string | null; submitted_at: string | null; due_at: string | null; updated_at: string }>
  const formNames = await loadTemplateNames(service, formList.map((row) => row.template_id))
  const forms: CompanyForm[] = formList.map((row) => ({
    id: row.id,
    name: formNames.get(row.template_id) ?? 'Form',
    status: row.status,
    controlNo: row.control_no,
    date: formatPHT(row.submitted_at ?? row.updated_at),
    overdue: isOverdue(row),
  }))

  const status = companySetupStatus(company, contacts)

  return (
    <CompanyDetailClient
      slug={slug}
      propertyName={property.name}
      company={company}
      contacts={contacts}
      setup={{ complete: Boolean(company.setup_completed_at) || status.complete, missing: status.missing, completedAt: company.setup_completed_at ? formatPHTDateTime(company.setup_completed_at) : null }}
      occupancies={occupancies}
      members={members}
      linkable={linkable}
      activeRequests={canViewRequests ? activeRequests : null}
      activity={canViewAudit ? activity : null}
      forms={canViewForms ? forms : null}
      canManage={can(actor, 'companies.manage')}
      canInvite={can(actor, 'members.manage')}
    />
  )
}
