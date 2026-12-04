import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { FLOOR_PATTERNS, floorPlanError, generateFloorLabels, type FloorPlan } from '@/lib/structure-labels'

interface Params {
  params: Promise<{ slug: string }>
}

/**
 * Adds the floors of a plan (basements, ground floor, numbered floors without skipped numbers) in one step
 * (floors.manage, D39). Floors whose name already exists are skipped; each new floor gets its whole-floor unit
 * (trigger, 032). When every floor has a level, the list is put in level order.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'floors.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const plan: FloorPlan = {
    basements: Number(body.basements ?? 0),
    groundLabel: typeof body.groundLabel === 'string' ? body.groundLabel : '',
    from: Number(body.from ?? 0),
    to: Number(body.to ?? 0),
    pattern: FLOOR_PATTERNS.includes(body.pattern as FloorPlan['pattern']) ? (body.pattern as FloorPlan['pattern']) : 'nF',
    skip: Array.isArray(body.skip) ? body.skip.filter((value): value is number => Number.isInteger(value)).slice(0, 50) : [],
  }
  const planError = floorPlanError(plan)
  if (planError) return NextResponse.json({ error: planError }, { status: 400 })

  const { data: existingRows, error: loadError } = await service.from('floors').select('id, label, level, sort_order').eq('property_id', propertyId)
  if (loadError) return NextResponse.json({ error: loadError.message }, { status: 500 })
  const existing = (existingRows ?? []) as Array<{ id: string; label: string; level: number | null; sort_order: number }>
  const taken = new Set(existing.map((floor) => floor.label.trim().toLowerCase()))
  const fresh = generateFloorLabels(plan).filter((floor) => !taken.has(floor.label.toLowerCase()))
  if (fresh.length === 0) return NextResponse.json({ error: 'Every floor of this plan already exists.' }, { status: 409 })

  const last = existing.reduce((max, floor) => Math.max(max, floor.sort_order), 0)
  const { data: created, error } = await service
    .from('floors')
    .insert(fresh.map((floor, index) => ({ property_id: propertyId, label: floor.label, level: floor.level, sort_order: last + index + 1 })))
    .select('id, label, level, sort_order')
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'Some of these floors were just added. Refresh and try again.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // Keep building order when every floor has a level (the generated ones always do)
  const all = [...existing, ...((created ?? []) as typeof existing)]
  if (all.every((floor) => floor.level !== null)) {
    const ordered = [...all].sort((a, b) => (a.level as number) - (b.level as number) || a.sort_order - b.sort_order)
    await Promise.all(
      ordered
        .map((floor, index) => ({ floor, sortOrder: index + 1 }))
        .filter(({ floor, sortOrder }) => floor.sort_order !== sortOrder)
        .map(({ floor, sortOrder }) => service.from('floors').update({ sort_order: sortOrder }).eq('id', floor.id).eq('property_id', propertyId))
    )
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'structure.floors_generated',
    entityType: 'property',
    entityId: propertyId,
    metadata: { count: fresh.length, first: fresh[0].label, last: fresh[fresh.length - 1].label, skipped: generateFloorLabels(plan).length - fresh.length },
  })
  return NextResponse.json({ created: created?.length ?? 0, skipped: generateFloorLabels(plan).length - fresh.length }, { status: 201 })
}
