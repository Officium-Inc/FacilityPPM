import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { describeUnit, endLeases, leaseDate, loadLeaseCompany, loadUnit } from '@/lib/structure-admin'
import { isLeasable } from '@/lib/structure-labels'
import { phtDate } from '@/lib/time'

interface Params {
  params: Promise<{ slug: string; unitId: string }>
}

/** Leases a vacant unit to a company (leases.manage, D39). Body: `{ companyId, startsOn? }` (default today, PHT). */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, unitId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'leases.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const body = (await request.json().catch(() => ({}))) as { companyId?: unknown; startsOn?: unknown }
  const startsOn = leaseDate(body.startsOn)
  if (!startsOn) return NextResponse.json({ error: 'Enter a valid start date.' }, { status: 400 })
  const [unit, company] = await Promise.all([loadUnit(service, propertyId, unitId), loadLeaseCompany(service, propertyId, body.companyId)])
  if (!unit || !unit.is_active) return NextResponse.json({ error: 'Unit not found.' }, { status: 404 })
  if (!isLeasable(unit.unit_type)) return NextResponse.json({ error: 'Common areas are not leased.' }, { status: 409 })
  if (!company.ok) return NextResponse.json({ error: company.error }, { status: company.status })

  const { error } = await service.from('unit_occupancies').insert({
    property_id: propertyId,
    unit_id: unit.id,
    company_id: company.company.id,
    starts_on: startsOn,
    created_by: actor.kind === 'member' ? actor.engineerId : null,
  })
  if (error) {
    // unit_occupancies_one_current: the unit is leased already
    if (error.code === '23505') return NextResponse.json({ error: 'This unit is already leased. End the current lease first.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'company.lease_started',
    entityType: 'tenant_company',
    entityId: company.company.id,
    metadata: { name: company.company.name, units: [await describeUnit(service, unit)], starts_on: startsOn },
  })
  return NextResponse.json({ success: true }, { status: 201 })
}

/** Ends the unit's current lease (leases.manage); the lease stays as history. Body: `{ endsOn? }` (default today). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const { slug, unitId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'leases.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const body = (await request.json().catch(() => ({}))) as { endsOn?: unknown }
  const endsOn = body.endsOn === undefined ? phtDate() : leaseDate(body.endsOn)
  if (!endsOn) return NextResponse.json({ error: 'Enter a valid end date.' }, { status: 400 })
  const unit = await loadUnit(service, propertyId, unitId)
  if (!unit) return NextResponse.json({ error: 'Unit not found.' }, { status: 404 })

  const { data: lease } = await service
    .from('unit_occupancies')
    .select('id, company_id, starts_on, company:tenant_companies(name)')
    .eq('unit_id', unit.id)
    .eq('property_id', propertyId)
    .is('ends_on', null)
    .maybeSingle()
  if (!lease) return NextResponse.json({ error: 'This unit has no current tenant.' }, { status: 404 })

  const ended = await endLeases(service, [{ id: lease.id as string, starts_on: lease.starts_on as string }], actor.kind === 'member' ? actor.engineerId : null, endsOn)
  if (ended.length === 0) return NextResponse.json({ error: 'The lease changed meanwhile. Refresh and try again.' }, { status: 409 })

  const company = (Array.isArray(lease.company) ? lease.company[0] : lease.company) as { name?: string } | null
  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'company.lease_ended',
    entityType: 'tenant_company',
    entityId: lease.company_id as string,
    metadata: { name: company?.name ?? null, units: [await describeUnit(service, unit)], ends_on: endsOn },
  })
  return NextResponse.json({ success: true })
}
