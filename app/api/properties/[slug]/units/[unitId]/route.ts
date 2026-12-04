import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { describeUnit, loadUnit, parseArea, restoreWholeFloorIfUndivided, retireWholeFloorUnit, unitHasHistory } from '@/lib/structure-admin'
import { isUnitType, splitsFloor } from '@/lib/structure-labels'

interface Params {
  params: Promise<{ slug: string; unitId: string }>
}

async function hasOpenLease(service: import('@supabase/supabase-js').SupabaseClient, unitId: string) {
  const { count } = await service.from('unit_occupancies').select('id', { count: 'exact', head: true }).eq('unit_id', unitId).is('ends_on', null)
  return (count ?? 0) > 0
}

/**
 * Renames a unit, changes its kind (suite, residence, common area), area or position (floors.manage, D39). The
 * whole-floor unit keeps its name and kind: it follows the floor.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, unitId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'floors.manage')
  if (!access.ok) return access.response
  const { propertyId } = access
  const unit = await loadUnit(service, propertyId, unitId)
  if (!unit || !unit.is_active) return NextResponse.json({ error: 'Unit not found.' }, { status: 404 })

  const body = (await request.json().catch(() => ({}))) as { label?: unknown; unitType?: unknown; areaSqm?: unknown; sortOrder?: unknown }
  const updates: Record<string, unknown> = {}
  const whole = unit.unit_type === 'whole_floor'

  if (body.label !== undefined) {
    const label = typeof body.label === 'string' ? body.label.trim().replace(/\s+/g, ' ') : ''
    if (!label || label.length > 60) return NextResponse.json({ error: 'The unit needs a name (up to 60 characters).' }, { status: 400 })
    if (whole && label !== unit.label) return NextResponse.json({ error: 'The whole-floor unit is named after its floor; rename the floor instead.' }, { status: 400 })
    updates.label = label
  }
  if (body.unitType !== undefined && body.unitType !== unit.unit_type) {
    if (whole || !isUnitType(body.unitType) || body.unitType === 'whole_floor') return NextResponse.json({ error: 'This unit cannot become that kind.' }, { status: 400 })
    if (body.unitType === 'common_area' && (await hasOpenLease(service, unit.id))) {
      return NextResponse.json({ error: 'End the lease before making this unit a common area.' }, { status: 409 })
    }
    // A common area that becomes a suite or residence divides the floor
    if (unit.floor_id && splitsFloor(body.unitType) && !splitsFloor(unit.unit_type)) {
      const retired = await retireWholeFloorUnit(service, propertyId, unit.floor_id)
      if (!retired.ok) return NextResponse.json({ error: retired.error }, { status: retired.status })
    }
    updates.unit_type = body.unitType
  }
  if (body.areaSqm !== undefined) {
    const area = parseArea(body.areaSqm)
    if (!area.ok) return NextResponse.json({ error: 'Enter the area in square meters.' }, { status: 400 })
    updates.area_sqm = area.area
  }
  if (body.sortOrder !== undefined) {
    if (!Number.isInteger(body.sortOrder)) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 })
    updates.sort_order = body.sortOrder
  }
  if (Object.keys(updates).length === 0) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })

  updates.updated_at = new Date().toISOString()
  const { data: updated, error } = await service.from('units').update(updates).eq('id', unit.id).eq('property_id', propertyId).select('*').maybeSingle()
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'Another unit here already has this name.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  // A suite that became a common area may leave the floor undivided again
  if (unit.floor_id && splitsFloor(unit.unit_type) && updates.unit_type && !splitsFloor(updates.unit_type as typeof unit.unit_type)) {
    await restoreWholeFloorIfUndivided(service, propertyId, unit.floor_id)
  }
  return NextResponse.json({ unit: updated })
}

/**
 * Removes a unit (floors.manage). Its lease must end first. A unit with history (past leases, work orders) is
 * retired instead of deleted. Removing a floor's last suite or residence brings back its whole-floor unit.
 */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, unitId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'floors.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access
  const unit = await loadUnit(service, propertyId, unitId)
  if (!unit || !unit.is_active) return NextResponse.json({ error: 'Unit not found.' }, { status: 404 })
  if (unit.unit_type === 'whole_floor') {
    return NextResponse.json({ error: 'The whole-floor unit follows its floor: delete the floor, or add units to divide it.' }, { status: 400 })
  }
  if (await hasOpenLease(service, unit.id)) return NextResponse.json({ error: 'End the lease on this unit before removing it.' }, { status: 409 })

  const location = await describeUnit(service, unit)
  const retire = await unitHasHistory(service, unit.id)
  const { error } = retire
    ? await service.from('units').update({ is_active: false, updated_at: new Date().toISOString() }).eq('id', unit.id).eq('property_id', propertyId)
    : await service.from('units').delete().eq('id', unit.id).eq('property_id', propertyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (unit.floor_id && splitsFloor(unit.unit_type)) await restoreWholeFloorIfUndivided(service, propertyId, unit.floor_id)

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'structure.unit_removed',
    entityType: 'property',
    entityId: propertyId,
    metadata: { unit: location, retired: retire },
  })
  return NextResponse.json({ success: true, retired: retire })
}
