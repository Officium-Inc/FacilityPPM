import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseCompanyProfileInput } from '@/lib/company-profile'
import { markSetupCompleteIfReady } from '@/lib/company-profile-server'
import { endLeases } from '@/lib/structure-admin'
import { phtDate } from '@/lib/time'

interface Params {
  params: Promise<{ slug: string; companyId: string }>
}

/**
 * Edits a tenant company's profile or (de)activates it (companies.manage, D5, D34). Deactivating a company also
 * ends its unit leases (D39); its tenant members lose request access until relinked.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, companyId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'companies.manage')
  if (!access.ok) return access.response
  const { propertyId } = access

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { isActive, ...profileInput } = body
  const parsed = parseCompanyProfileInput(profileInput, { partial: true })
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (isActive !== undefined && typeof isActive !== 'boolean') {
    return NextResponse.json({ error: 'isActive must be true or false.' }, { status: 400 })
  }

  const updates: Record<string, unknown> = { ...parsed.fields }
  if (isActive !== undefined) updates.is_active = isActive
  if (Object.keys(updates).length === 0) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })
  updates.updated_at = new Date().toISOString()

  const { data: before } = await service
    .from('tenant_companies')
    .select('is_active')
    .eq('id', companyId)
    .eq('property_id', propertyId)
    .maybeSingle()
  if (!before) return NextResponse.json({ error: 'Company not found.' }, { status: 404 })

  const { data: company, error } = await service
    .from('tenant_companies')
    .update(updates)
    .eq('id', companyId)
    .eq('property_id', propertyId)
    .select('*')
    .maybeSingle()

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'A company with this name already exists.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 })

  // A deactivated company gives up its units: its leases end today (D39)
  if (isActive === false) {
    const { data: leases } = await service
      .from('unit_occupancies')
      .select('id, starts_on')
      .eq('company_id', companyId)
      .eq('property_id', propertyId)
      .is('ends_on', null)
    if (leases?.length) {
      await endLeases(service, leases as Array<{ id: string; starts_on: string }>, access.actor.kind === 'member' ? access.actor.engineerId : null, phtDate())
    }
  }

  const audit = { propertyId, userId: session.user.id, actor: access.actor, entityType: 'tenant_company', entityId: companyId }
  const changed = Object.keys(parsed.fields)
  if (changed.length > 0) {
    await logAudit(service, { ...audit, action: 'company.updated', metadata: { name: company.name, changed } })
  }
  if (isActive !== undefined && isActive !== before.is_active) {
    await logAudit(service, { ...audit, action: isActive ? 'company.reactivated' : 'company.deactivated', metadata: { name: company.name } })
  }

  const setupCompleted = changed.length > 0 && (await markSetupCompleteIfReady(service, propertyId, companyId))
  return NextResponse.json({ company, setupCompleted })
}
