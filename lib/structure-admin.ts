import type { SupabaseClient } from '@supabase/supabase-js'
import type { Unit } from '@/types'
import { phtDate } from '@/lib/time'
import { splitsFloor, unitLocation } from '@/lib/structure-labels'

/**
 * Changes to a property's floors, units and leases (032, D39), shared by the structure routes. Callers authorize
 * first (floors.manage for floors and units, leases.manage for leases) and pass the property id they authorized.
 */

type Service = SupabaseClient
type Failure = { ok: false; status: number; error: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** A lease date from the body (`YYYY-MM-DD`), today (PHT) when missing; null when invalid. */
export function leaseDate(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return phtDate()
  if (typeof value !== 'string' || !DATE.test(value)) return null
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null
}

export async function loadUnit(service: Service, propertyId: string, unitId: string): Promise<Unit | null> {
  if (!/^[0-9a-f-]{36}$/i.test(unitId)) return null
  const { data } = await service.from('units').select('*').eq('id', unitId).eq('property_id', propertyId).maybeSingle()
  return (data as Unit | null) ?? null
}

/** "12F · 12A" for messages and the audit log. */
export async function describeUnit(service: Service, unit: Pick<Unit, 'floor_id' | 'label' | 'unit_type'>) {
  if (!unit.floor_id) return unitLocation(null, unit) ?? unit.label
  const { data } = await service.from('floors').select('label').eq('id', unit.floor_id).maybeSingle()
  return unitLocation((data?.label as string | undefined) ?? null, unit) ?? unit.label
}

/**
 * Before a floor gets its first suite or residence: retire its whole-floor unit. Refused while the whole floor is
 * leased (the lease must end first, so a tenant never silently loses its space).
 */
export async function retireWholeFloorUnit(service: Service, propertyId: string, floorId: string): Promise<{ ok: true } | Failure> {
  const { data: whole } = await service
    .from('units')
    .select('id')
    .eq('property_id', propertyId)
    .eq('floor_id', floorId)
    .eq('unit_type', 'whole_floor')
    .eq('is_active', true)
    .maybeSingle()
  if (!whole) return { ok: true }

  const { data: lease } = await service
    .from('unit_occupancies')
    .select('id, company:tenant_companies(name)')
    .eq('unit_id', whole.id)
    .is('ends_on', null)
    .maybeSingle()
  if (lease) {
    const company = (Array.isArray(lease.company) ? lease.company[0] : lease.company) as { name?: string } | null
    return {
      ok: false,
      status: 409,
      error: `The whole floor is leased to ${company?.name ?? 'a tenant'}. End that lease before dividing the floor into units.`,
    }
  }
  const { error } = await service.from('units').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', whole.id)
  if (error) return { ok: false, status: 500, error: error.message }
  return { ok: true }
}

/** After a floor's last suite or residence is removed: the floor is one unit again (its whole-floor unit returns). */
export async function restoreWholeFloorIfUndivided(service: Service, propertyId: string, floorId: string) {
  const { data: units } = await service.from('units').select('id, unit_type, is_active').eq('property_id', propertyId).eq('floor_id', floorId)
  const rows = (units ?? []) as Array<Pick<Unit, 'id' | 'unit_type' | 'is_active'>>
  if (rows.some((unit) => unit.is_active && splitsFloor(unit.unit_type))) return
  const whole = rows.find((unit) => unit.unit_type === 'whole_floor')
  if (whole) {
    if (!whole.is_active) await service.from('units').update({ is_active: true, updated_at: new Date().toISOString() }).eq('id', whole.id)
    return
  }
  await service.from('units').insert({ property_id: propertyId, floor_id: floorId, label: 'Whole floor', unit_type: 'whole_floor', sort_order: 0 })
}

/** Whether a unit has history (past leases or work orders), so removing it keeps it as retired instead of deleting. */
export async function unitHasHistory(service: Service, unitId: string) {
  const [{ count: leases }, { count: orders }] = await Promise.all([
    service.from('unit_occupancies').select('id', { count: 'exact', head: true }).eq('unit_id', unitId),
    service.from('work_orders').select('id', { count: 'exact', head: true }).eq('unit_id', unitId),
  ])
  return (leases ?? 0) > 0 || (orders ?? 0) > 0
}

/** An active company of the property, for a lease. */
export async function loadLeaseCompany(service: Service, propertyId: string, companyId: unknown): Promise<{ ok: true; company: { id: string; name: string } } | Failure> {
  if (typeof companyId !== 'string' || !/^[0-9a-f-]{36}$/i.test(companyId)) return { ok: false, status: 400, error: 'Select a company.' }
  const { data } = await service.from('tenant_companies').select('id, name, is_active').eq('id', companyId).eq('property_id', propertyId).maybeSingle()
  if (!data) return { ok: false, status: 404, error: 'Company not found.' }
  if (!data.is_active) return { ok: false, status: 409, error: 'This company is deactivated.' }
  return { ok: true, company: { id: data.id as string, name: data.name as string } }
}

/** Ends open leases (never before they started). Returns the ended leases. */
export async function endLeases(service: Service, leases: Array<{ id: string; starts_on: string }>, endedBy: string | null, endsOn: string) {
  const ended: string[] = []
  for (const lease of leases) {
    const { data } = await service
      .from('unit_occupancies')
      .update({ ends_on: endsOn < lease.starts_on ? lease.starts_on : endsOn, ended_by: endedBy })
      .eq('id', lease.id)
      .is('ends_on', null)
      .select('id')
    if (data?.length) ended.push(lease.id)
  }
  return ended
}

/** Parses an area in m² (optional). */
export function parseArea(value: unknown): { ok: true; area: number | null } | { ok: false } {
  if (value === undefined || value === null || value === '') return { ok: true, area: null }
  const area = typeof value === 'number' ? value : Number(String(value).trim())
  return Number.isFinite(area) && area > 0 && area < 1e8 ? { ok: true, area: Math.round(area * 100) / 100 } : { ok: false }
}
