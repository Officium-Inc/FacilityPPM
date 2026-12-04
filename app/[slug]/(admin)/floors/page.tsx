import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { DEFAULT_UNIT_TYPE, isPropertyType, occupantWording } from '@/lib/property-types'
import { loadStructure } from '@/lib/structure'
import { phtDate } from '@/lib/time'
import StructureClient, { type TenantMember } from './StructureClient'

interface Props {
  params: Promise<{ slug: string }>
}

function rolePortal(value: unknown) {
  const row = (Array.isArray(value) ? value[0] : value) as { portal?: string } | null | undefined
  return row?.portal ?? null
}

/** Floors & Units (D39): the property's floors, their units and who leases them, and the tenant users to link. */
export default async function FloorsUnitsPage({ params }: Props) {
  const { slug } = await params
  const { service, property, actor } = await requirePage(slug, 'floors.view')

  const [structure, { data: members }] = await Promise.all([
    loadStructure(service, property.id),
    service
      .from('engineers')
      .select('id, full_name, email, is_active, company_id, property_role:property_roles(portal)')
      .eq('property_id', property.id)
      .order('full_name'),
  ])

  const tenantMembers: TenantMember[] = (members ?? [])
    // Members with a Tenant Portal role (any custom tenant role too)
    .filter((member) => rolePortal(member.property_role) === 'tenant')
    .map((member) => ({
      id: member.id as string,
      full_name: member.full_name as string,
      email: member.email as string,
      is_active: member.is_active !== false,
      company_id: (member.company_id as string | null) ?? null,
    }))

  const type = isPropertyType(property.property_type) ? property.property_type : 'commercial'
  return (
    <StructureClient
      slug={slug}
      floors={structure.floors}
      otherUnits={structure.otherUnits}
      companies={structure.companies}
      tenantMembers={tenantMembers}
      wording={occupantWording(type)}
      defaultUnitType={DEFAULT_UNIT_TYPE[type]}
      today={phtDate()}
      canManageFloors={can(actor, 'floors.manage')}
      canLease={can(actor, 'leases.manage')}
      canManageCompanies={can(actor, 'companies.manage')}
      canInviteMembers={can(actor, 'members.manage')}
    />
  )
}
