import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { applyWorkOrderScope } from '@/lib/authz/records'
import { companySetupStatus, type CompanyContact } from '@/lib/company-profile'
import { loadStructure } from '@/lib/structure'
import CompaniesClient, { type CompanyListRow } from './CompaniesClient'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ q?: string; status?: string; setup?: string; floor?: string }>
}

const CLOSED_STATUSES = '(completed,cancelled)'
// A plain string (not a literal type) keeps supabase-js from inferring the row shape at compile time
const OPEN_ORDER_COLUMNS: string = 'company_id'

function rolePortal(value: unknown) {
  const row = (Array.isArray(value) ? value[0] : value) as { portal?: string } | null | undefined
  return row?.portal ?? null
}

/** Tenant Companies (D34): every company of the property with its floors, users, open requests and setup state. */
export default async function CompaniesPage({ params, searchParams }: Props) {
  const { slug } = await params
  const filters = await searchParams
  const { service, property, actor } = await requirePage(slug, 'floors.view')
  const canViewRequests = can(actor, 'workRequest.view')

  // Scope first (as the other list pages do), then narrow to open requests of a company
  const ordersBase = service.from('work_orders').select(OPEN_ORDER_COLUMNS).eq('property_id', property.id)
  const scopedOrders = canViewRequests ? applyWorkOrderScope(ordersBase, actor) : null
  const openOrdersQuery = scopedOrders
    ? scopedOrders.not('company_id', 'is', null).not('status', 'in', CLOSED_STATUSES)
    : null

  const [{ floors, companies }, { data: contactRows }, { data: memberRows }, openOrders] = await Promise.all([
    loadStructure(service, property.id),
    service.from('tenant_company_contacts').select('company_id, kind, full_name, job_title, email, phone').eq('property_id', property.id),
    service
      .from('engineers')
      .select('company_id, is_active, property_role:property_roles(portal)')
      .eq('property_id', property.id)
      .not('company_id', 'is', null),
    openOrdersQuery ? openOrdersQuery : Promise.resolve({ data: [] as Array<{ company_id: string | null }> }),
  ])

  const contactsByCompany = new Map<string, CompanyContact[]>()
  for (const row of (contactRows ?? []) as Array<CompanyContact & { company_id: string }>) {
    contactsByCompany.set(row.company_id, [...(contactsByCompany.get(row.company_id) ?? []), row])
  }
  const usersByCompany = new Map<string, number>()
  for (const member of memberRows ?? []) {
    if (member.is_active === false || rolePortal(member.property_role) !== 'tenant') continue
    const companyId = member.company_id as string
    usersByCompany.set(companyId, (usersByCompany.get(companyId) ?? 0) + 1)
  }
  const openByCompany = new Map<string, number>()
  for (const order of (openOrders.data ?? []) as Array<{ company_id: string | null }>) {
    if (order.company_id) openByCompany.set(order.company_id, (openByCompany.get(order.company_id) ?? 0) + 1)
  }

  const rows: CompanyListRow[] = companies.map((company) => {
    const status = companySetupStatus(company, contactsByCompany.get(company.id) ?? [])
    return {
      id: company.id,
      name: company.name,
      legalName: company.legal_name ?? null,
      tin: company.tin ?? null,
      contactName: company.contact_name,
      contactEmail: company.contact_email,
      contactPhone: company.contact_phone,
      isActive: company.is_active,
      floors: company.floors.map((floor) => ({ id: floor.id, label: floor.label })),
      units: company.units.map((unit) => unit.location),
      users: usersByCompany.get(company.id) ?? 0,
      openRequests: canViewRequests ? openByCompany.get(company.id) ?? 0 : null,
      setupComplete: Boolean(company.setup_completed_at) || status.complete,
      missing: status.missing.length,
    }
  })

  return (
    <CompaniesClient
      slug={slug}
      rows={rows}
      floors={floors.map((floor) => ({ id: floor.id, label: floor.label }))}
      canManage={can(actor, 'companies.manage')}
      initialFilters={{
        q: filters.q ?? '',
        status: filters.status === 'inactive' || filters.status === 'all' ? filters.status : 'active',
        setup: filters.setup === 'complete' || filters.setup === 'incomplete' ? filters.setup : '',
        floor: filters.floor ?? '',
      }}
    />
  )
}
