import type { SupabaseClient } from '@supabase/supabase-js'
import type { Floor, TenantCompany, Unit, UnitOccupancy, UnitType } from '@/types'
import { isLeasable, pickRequestUnit, sortFloors, sortUnits, splitsFloor, unitLocation, type RequestUnitResult } from '@/lib/structure-labels'

/**
 * The structure of a property (032, D39): floors → units → leases → tenant companies. Callers authorize first;
 * these read with the service client. Types only from client-safe modules, so client components may import the
 * types.
 */

type Service = SupabaseClient

export interface UnitWithLease extends Unit {
  lease: Pick<UnitOccupancy, 'id' | 'company_id' | 'starts_on'> | null
  company: { id: string; name: string; is_active: boolean } | null
}

export interface FloorWithUnits extends Floor {
  /** Active units: the whole-floor unit while the floor is not split, else its suites/residences; common areas. */
  units: UnitWithLease[]
  /** Companies leasing a unit on the floor now. */
  companies: Array<{ id: string; name: string }>
  /** Split into suites or residences (the whole-floor unit is retired). */
  split: boolean
}

export interface CompanyUnit {
  id: string
  label: string
  unitType: UnitType
  floorId: string | null
  floorLabel: string | null
  /** "12F · 12A", "12F (whole floor)", "Parking". */
  location: string
  leaseId: string
  startsOn: string
}

export interface CompanyWithUnits extends TenantCompany {
  units: CompanyUnit[]
  /** Floors where the company leases a unit now. */
  floors: Floor[]
}

export interface Structure {
  floors: FloorWithUnits[]
  /** Active units without a floor (a house, the parking, the grounds). */
  otherUnits: UnitWithLease[]
  companies: CompanyWithUnits[]
}

export { sortFloors }

function toCompanyUnit(unit: Unit, floor: Floor | null, lease: Pick<UnitOccupancy, 'id' | 'starts_on'>): CompanyUnit {
  return {
    id: unit.id,
    label: unit.label,
    unitType: unit.unit_type,
    floorId: unit.floor_id,
    floorLabel: floor?.label ?? null,
    location: unitLocation(floor?.label, unit) ?? unit.label,
    leaseId: lease.id,
    startsOn: lease.starts_on,
  }
}

function sortCompanyUnits(units: CompanyUnit[], floors: Floor[]) {
  const order = new Map(sortFloors(floors).map((floor, index) => [floor.id, index]))
  return [...units].sort(
    (a, b) => (order.get(a.floorId ?? '') ?? 1e6) - (order.get(b.floorId ?? '') ?? 1e6) || a.label.localeCompare(b.label, undefined, { numeric: true })
  )
}

/** Floors with their units and tenants, units without a floor, and companies with what they lease, for one property. */
export async function loadStructure(service: Service, propertyId: string): Promise<Structure> {
  const [{ data: floorRows }, { data: unitRows }, { data: leaseRows }, { data: companyRows }] = await Promise.all([
    service.from('floors').select('*').eq('property_id', propertyId),
    service.from('units').select('*').eq('property_id', propertyId).eq('is_active', true),
    service.from('unit_occupancies').select('id, unit_id, company_id, starts_on').eq('property_id', propertyId).is('ends_on', null),
    service.from('tenant_companies').select('*').eq('property_id', propertyId).order('name'),
  ])

  const floors = sortFloors((floorRows ?? []) as Floor[])
  const companies = (companyRows ?? []) as TenantCompany[]
  const companyById = new Map(companies.map((company) => [company.id, company]))
  const leaseByUnit = new Map(((leaseRows ?? []) as Array<Pick<UnitOccupancy, 'id' | 'unit_id' | 'company_id' | 'starts_on'>>).map((lease) => [lease.unit_id, lease]))
  const floorById = new Map(floors.map((floor) => [floor.id, floor]))

  const units: UnitWithLease[] = sortUnits((unitRows ?? []) as Unit[]).map((unit) => {
    const lease = leaseByUnit.get(unit.id) ?? null
    const company = lease ? companyById.get(lease.company_id) ?? null : null
    return {
      ...unit,
      lease: lease ? { id: lease.id, company_id: lease.company_id, starts_on: lease.starts_on } : null,
      company: company ? { id: company.id, name: company.name, is_active: company.is_active } : null,
    }
  })

  const floorNodes: FloorWithUnits[] = floors.map((floor) => {
    const floorUnits = units.filter((unit) => unit.floor_id === floor.id)
    const tenants = new Map<string, string>()
    for (const unit of floorUnits) if (unit.company) tenants.set(unit.company.id, unit.company.name)
    return {
      ...floor,
      units: floorUnits,
      companies: [...tenants].map(([id, name]) => ({ id, name })),
      split: floorUnits.some((unit) => splitsFloor(unit.unit_type)),
    }
  })

  const companyNodes: CompanyWithUnits[] = companies.map((company) => {
    const leased = units
      .filter((unit) => unit.lease?.company_id === company.id)
      .map((unit) => toCompanyUnit(unit, unit.floor_id ? floorById.get(unit.floor_id) ?? null : null, unit.lease!))
    const floorIds = new Set(leased.map((unit) => unit.floorId).filter((id): id is string => Boolean(id)))
    return { ...company, units: sortCompanyUnits(leased, floors), floors: floors.filter((floor) => floorIds.has(floor.id)) }
  })

  return { floors: floorNodes, otherUnits: units.filter((unit) => !unit.floor_id), companies: companyNodes }
}

/** The units a company leases now, with their floors, in building order. */
export async function loadCompanyUnits(service: Service, propertyId: string, companyId: string): Promise<CompanyUnit[]> {
  const { data: leaseRows } = await service
    .from('unit_occupancies')
    .select('id, unit_id, starts_on')
    .eq('property_id', propertyId)
    .eq('company_id', companyId)
    .is('ends_on', null)
  const leases = (leaseRows ?? []) as Array<Pick<UnitOccupancy, 'id' | 'unit_id' | 'starts_on'>>
  if (leases.length === 0) return []

  const { data: unitRows } = await service.from('units').select('*').eq('property_id', propertyId).in('id', leases.map((lease) => lease.unit_id))
  const units = ((unitRows ?? []) as Unit[]).filter((unit) => unit.is_active && isLeasable(unit.unit_type))
  const floorIds = [...new Set(units.map((unit) => unit.floor_id).filter((id): id is string => Boolean(id)))]
  const { data: floorRows } = floorIds.length
    ? await service.from('floors').select('*').eq('property_id', propertyId).in('id', floorIds)
    : { data: [] as Floor[] }
  const floors = (floorRows ?? []) as Floor[]
  const floorById = new Map(floors.map((floor) => [floor.id, floor]))
  const leaseByUnit = new Map(leases.map((lease) => [lease.unit_id, lease]))

  return sortCompanyUnits(
    units.map((unit) => toCompanyUnit(unit, unit.floor_id ? floorById.get(unit.floor_id) ?? null : null, leaseByUnit.get(unit.id)!)),
    floors
  )
}

/** The floors where a company leases a unit now (announcement floor audiences, forms prefill). */
export async function loadCompanyFloors(service: Service, propertyId: string, companyId: string): Promise<Array<{ id: string; label: string }>> {
  const units = await loadCompanyUnits(service, propertyId, companyId)
  const seen = new Map<string, string>()
  for (const unit of units) if (unit.floorId && unit.floorLabel) seen.set(unit.floorId, unit.floorLabel)
  return [...seen].map(([id, label]) => ({ id, label }))
}

export interface CommonArea {
  id: string
  floorId: string | null
  location: string
}

/** The property's active common areas (lobby, parking …), which staff can name on requests. */
export async function loadCommonAreas(service: Service, propertyId: string): Promise<CommonArea[]> {
  const [{ data: unitRows }, { data: floorRows }] = await Promise.all([
    service.from('units').select('*').eq('property_id', propertyId).eq('unit_type', 'common_area').eq('is_active', true),
    service.from('floors').select('id, label, sort_order').eq('property_id', propertyId),
  ])
  const floors = (floorRows ?? []) as Array<Pick<Floor, 'id' | 'label' | 'sort_order'>>
  const floorById = new Map(floors.map((floor) => [floor.id, floor]))
  const order = new Map(sortFloors(floors).map((floor, index) => [floor.id, index]))
  return sortUnits((unitRows ?? []) as Unit[])
    .sort((a, b) => (order.get(a.floor_id ?? '') ?? -1) - (order.get(b.floor_id ?? '') ?? -1))
    .map((unit) => ({ id: unit.id, floorId: unit.floor_id, location: unitLocation(unit.floor_id ? floorById.get(unit.floor_id)?.label : null, unit) ?? unit.label }))
}

function idOrNull(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : null
}

/**
 * The unit (and floor) of a new request, never taken from the body alone (D39): one of the company's leased units,
 * or with `allowCommonAreas` (staff) one of the property's common areas. See `pickRequestUnit()`.
 */
export async function resolveRequestUnit(
  service: Service,
  propertyId: string,
  companyId: string | null,
  requested: { unitId?: unknown; floorId?: unknown },
  options: { allowCommonAreas?: boolean } = {}
): Promise<RequestUnitResult> {
  const [leased, common] = await Promise.all([
    companyId ? loadCompanyUnits(service, propertyId, companyId) : Promise.resolve([]),
    options.allowCommonAreas ? loadCommonAreas(service, propertyId) : Promise.resolve([]),
  ])
  return pickRequestUnit(
    [
      ...leased.map((unit) => ({ id: unit.id, floorId: unit.floorId, kind: 'leased' as const })),
      ...common.map((unit) => ({ id: unit.id, floorId: unit.floorId, kind: 'common' as const })),
    ],
    { unitId: idOrNull(requested.unitId), floorId: idOrNull(requested.floorId) }
  )
}
