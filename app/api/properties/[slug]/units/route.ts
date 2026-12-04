import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseArea, restoreWholeFloorIfUndivided, retireWholeFloorUnit } from '@/lib/structure-admin'
import { UNIT_LIMITS, isUnitType, splitsFloor } from '@/lib/structure-labels'

interface Params {
  params: Promise<{ slug: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Adds units to a floor, or spaces without a floor (floors.manage, D39). Body: `{ floorId: string | null,
 * unitType: 'suite' | 'residence' | 'common_area', labels: string[], areaSqm? }`. The first suite or residence on a
 * floor retires its whole-floor unit (refused while the whole floor is leased).
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'floors.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const body = (await request.json().catch(() => ({}))) as { floorId?: unknown; unitType?: unknown; labels?: unknown; areaSqm?: unknown }
  if (!isUnitType(body.unitType) || body.unitType === 'whole_floor') return NextResponse.json({ error: 'Choose the kind of unit.' }, { status: 400 })
  const unitType = body.unitType
  const labels = Array.isArray(body.labels) ? body.labels.map((label) => (typeof label === 'string' ? label.trim().replace(/\s+/g, ' ') : '')) : []
  if (labels.length === 0 || labels.length > UNIT_LIMITS.perBatch) return NextResponse.json({ error: `Add 1 to ${UNIT_LIMITS.perBatch} units at a time.` }, { status: 400 })
  if (labels.some((label) => !label || label.length > 60)) return NextResponse.json({ error: 'Every unit needs a name (up to 60 characters).' }, { status: 400 })
  if (new Set(labels.map((label) => label.toLowerCase())).size !== labels.length) return NextResponse.json({ error: 'The unit names repeat.' }, { status: 400 })
  const area = parseArea(body.areaSqm)
  if (!area.ok) return NextResponse.json({ error: 'Enter the area in square meters.' }, { status: 400 })

  let floorId: string | null = null
  let floorLabel: string | null = null
  if (body.floorId !== null && body.floorId !== undefined && body.floorId !== '') {
    if (typeof body.floorId !== 'string' || !UUID.test(body.floorId)) return NextResponse.json({ error: 'Floor not found.' }, { status: 404 })
    const { data: floor } = await service.from('floors').select('id, label').eq('id', body.floorId).eq('property_id', propertyId).maybeSingle()
    if (!floor) return NextResponse.json({ error: 'Floor not found.' }, { status: 404 })
    floorId = floor.id as string
    floorLabel = floor.label as string
  }

  // Names already used by active units of the same floor (or of the spaces without a floor)
  let existingQuery = service.from('units').select('label, sort_order').eq('property_id', propertyId).eq('is_active', true)
  existingQuery = floorId ? existingQuery.eq('floor_id', floorId) : existingQuery.is('floor_id', null)
  const { data: existing } = await existingQuery
  const taken = new Set((existing ?? []).map((unit) => (unit.label as string).toLowerCase()))
  const clash = labels.filter((label) => taken.has(label.toLowerCase()))
  if (clash.length) return NextResponse.json({ error: `Already used here: ${clash.join(', ')}.` }, { status: 409 })

  const retiring = floorId !== null && splitsFloor(unitType)
  if (retiring) {
    const retired = await retireWholeFloorUnit(service, propertyId, floorId as string)
    if (!retired.ok) return NextResponse.json({ error: retired.error }, { status: retired.status })
  }

  const last = (existing ?? []).reduce((max, unit) => Math.max(max, unit.sort_order as number), 0)
  const { data: created, error } = await service
    .from('units')
    .insert(labels.map((label, index) => ({ property_id: propertyId, floor_id: floorId, label, unit_type: unitType, area_sqm: area.area, sort_order: last + index + 1 })))
    .select('id')
  if (error) {
    if (retiring) await restoreWholeFloorIfUndivided(service, propertyId, floorId as string)
    if (error.code === '23505') return NextResponse.json({ error: 'A unit with one of these names was just added. Refresh and try again.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'structure.units_added',
    entityType: 'property',
    entityId: propertyId,
    metadata: { floor: floorLabel, unit_type: unitType, labels: labels.slice(0, 20), count: labels.length },
  })
  return NextResponse.json({ created: created?.length ?? 0 }, { status: 201 })
}
