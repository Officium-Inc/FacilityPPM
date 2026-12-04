import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { endLeases, leaseDate, loadLeaseCompany } from '@/lib/structure-admin'
import { isLeasable, unitLocation } from '@/lib/structure-labels'
import { phtDate } from '@/lib/time'
import type { Unit } from '@/types'

interface Params {
  params: Promise<{ slug: string; floorId: string }>
}

async function loadFloor(service: import('@supabase/supabase-js').SupabaseClient, propertyId: string, floorId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(floorId)) return null
  const { data } = await service.from('floors').select('id, label').eq('id', floorId).eq('property_id', propertyId).maybeSingle()
  return data as { id: string; label: string } | null
}

/**
 * Leases a whole floor to a company (leases.manage, D39): every active leasable unit on it — the whole-floor unit,
 * or all its suites/residences. Units the company already leases are kept; a unit leased to another company stops it.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, floorId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'leases.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const body = (await request.json().catch(() => ({}))) as { companyId?: unknown; startsOn?: unknown }
  const startsOn = leaseDate(body.startsOn)
  if (!startsOn) return NextResponse.json({ error: 'Enter a valid start date.' }, { status: 400 })
  const [floor, company] = await Promise.all([loadFloor(service, propertyId, floorId), loadLeaseCompany(service, propertyId, body.companyId)])
  if (!floor) return NextResponse.json({ error: 'Floor not found.' }, { status: 404 })
  if (!company.ok) return NextResponse.json({ error: company.error }, { status: company.status })

  const { data: unitRows } = await service.from('units').select('*').eq('property_id', propertyId).eq('floor_id', floor.id).eq('is_active', true)
  const units = ((unitRows ?? []) as Unit[]).filter((unit) => isLeasable(unit.unit_type))
  if (units.length === 0) return NextResponse.json({ error: 'This floor has no units to lease.' }, { status: 409 })

  const { data: leaseRows } = await service
    .from('unit_occupancies')
    .select('unit_id, company_id')
    .in('unit_id', units.map((unit) => unit.id))
    .is('ends_on', null)
  const leases = (leaseRows ?? []) as Array<{ unit_id: string; company_id: string }>
  const others = leases.filter((lease) => lease.company_id !== company.company.id)
  if (others.length) {
    const labels = units.filter((unit) => others.some((lease) => lease.unit_id === unit.id)).map((unit) => unitLocation(floor.label, unit))
    return NextResponse.json({ error: `Some units are leased to another tenant: ${labels.join(', ')}. End those leases first.` }, { status: 409 })
  }
  const vacant = units.filter((unit) => !leases.some((lease) => lease.unit_id === unit.id))
  if (vacant.length === 0) return NextResponse.json({ error: `${company.company.name} already leases the whole floor.` }, { status: 409 })

  const { error } = await service.from('unit_occupancies').insert(
    vacant.map((unit) => ({
      property_id: propertyId,
      unit_id: unit.id,
      company_id: company.company.id,
      starts_on: startsOn,
      created_by: actor.kind === 'member' ? actor.engineerId : null,
    }))
  )
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'A unit on this floor was just leased. Refresh and try again.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'company.lease_started',
    entityType: 'tenant_company',
    entityId: company.company.id,
    metadata: { name: company.company.name, units: vacant.map((unit) => unitLocation(floor.label, unit)), floor: floor.label, starts_on: startsOn },
  })
  return NextResponse.json({ leased: vacant.length }, { status: 201 })
}

/** Ends the leases on a floor (leases.manage): every unit, or only those of `companyId`. */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { slug, floorId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'leases.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const body = (await request.json().catch(() => ({}))) as { companyId?: unknown; endsOn?: unknown }
  const endsOn = body.endsOn === undefined ? phtDate() : leaseDate(body.endsOn)
  if (!endsOn) return NextResponse.json({ error: 'Enter a valid end date.' }, { status: 400 })
  const floor = await loadFloor(service, propertyId, floorId)
  if (!floor) return NextResponse.json({ error: 'Floor not found.' }, { status: 404 })

  const { data: unitRows } = await service.from('units').select('*').eq('property_id', propertyId).eq('floor_id', floor.id)
  const units = (unitRows ?? []) as Unit[]
  if (units.length === 0) return NextResponse.json({ error: 'This floor has no current tenant.' }, { status: 404 })
  let query = service.from('unit_occupancies').select('id, unit_id, company_id, starts_on').in('unit_id', units.map((unit) => unit.id)).is('ends_on', null)
  if (typeof body.companyId === 'string') query = query.eq('company_id', body.companyId)
  const { data: leaseRows } = await query
  const leases = (leaseRows ?? []) as Array<{ id: string; unit_id: string; company_id: string; starts_on: string }>
  if (leases.length === 0) return NextResponse.json({ error: 'This floor has no current tenant.' }, { status: 404 })

  const ended = await endLeases(service, leases, actor.kind === 'member' ? actor.engineerId : null, endsOn)
  const companyIds = [...new Set(leases.filter((lease) => ended.includes(lease.id)).map((lease) => lease.company_id))]
  const { data: companies } = companyIds.length ? await service.from('tenant_companies').select('id, name').in('id', companyIds) : { data: [] }
  for (const company of companies ?? []) {
    const companyUnits = leases.filter((lease) => lease.company_id === company.id && ended.includes(lease.id)).map((lease) => units.find((unit) => unit.id === lease.unit_id))
    await logAudit(service, {
      propertyId,
      userId: session.user.id,
      actor,
      action: 'company.lease_ended',
      entityType: 'tenant_company',
      entityId: company.id as string,
      metadata: { name: company.name, units: companyUnits.filter(Boolean).map((unit) => unitLocation(floor.label, unit as Unit)), floor: floor.label, ends_on: endsOn },
    })
  }
  return NextResponse.json({ ended: ended.length })
}
