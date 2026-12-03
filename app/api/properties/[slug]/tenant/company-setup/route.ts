import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { companySetupStatus, needsCompanySetup, parseCompanyProfileInput, parseContactList } from '@/lib/company-profile'
import { loadCompanyProfile } from '@/lib/company-profile-server'

interface Params {
  params: Promise<{ slug: string }>
}

/**
 * The tenant's first-time company setup (D34): any active tenant member of the company completes the profile
 * once, while it is incomplete. Afterwards only staff with companies.manage change it.
 * Body: { profile: { name, legalName, businessType, …, contactPhone }, contacts: [{ kind, fullName, jobTitle, email, phone, relationship }] }
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'portal.tenant')
  if (!access.ok) return access.response
  const { actor, propertyId } = access
  if (actor.kind !== 'member' || actor.portal !== 'tenant') {
    return NextResponse.json({ error: 'Only tenant members complete the company setup.' }, { status: 403 })
  }
  if (!actor.companyId) {
    return NextResponse.json({ error: "Your account isn't linked to a company yet. Contact your property administrator." }, { status: 403 })
  }

  const current = await loadCompanyProfile(service, propertyId, actor.companyId)
  if (!current) return NextResponse.json({ error: 'Your company could not be loaded. Try again.' }, { status: 500 })
  if (!needsCompanySetup(current.company, current.contacts)) {
    return NextResponse.json({ error: 'Your company profile is already complete.' }, { status: 409 })
  }

  const body = (await request.json().catch(() => null)) as { profile?: unknown; contacts?: unknown } | null
  const profile = parseCompanyProfileInput(body?.profile, { partial: false })
  if ('error' in profile) return NextResponse.json({ error: profile.error }, { status: 400 })
  const contacts = parseContactList(body?.contacts)
  if ('error' in contacts) return NextResponse.json({ error: contacts.error }, { status: 400 })

  const status = companySetupStatus(profile.fields, contacts.contacts)
  if (!status.complete) {
    return NextResponse.json({ error: `Still missing: ${status.missing.join(', ')}.`, missing: status.missing }, { status: 400 })
  }

  const { data: completed, error } = await service.rpc('complete_company_setup', {
    p_property: propertyId,
    p_company: actor.companyId,
    p_member: actor.engineerId,
    p_profile: profile.fields,
    p_contacts: contacts.contacts,
  })
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'Another company at this property already uses this name.' }, { status: 409 })
    if (error.code === '23514') return NextResponse.json({ error: 'Some details are not valid. Check the form and try again.' }, { status: 400 })
    console.error('[company-setup] failed:', error.message)
    return NextResponse.json({ error: 'The company profile could not be saved. Try again.' }, { status: 500 })
  }
  if (!completed) {
    return NextResponse.json({ error: 'A colleague has just completed your company profile.' }, { status: 409 })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'company.setup_completed',
    entityType: 'tenant_company',
    entityId: actor.companyId,
    metadata: { name: profile.fields.name, contacts: contacts.contacts.length },
  })

  return NextResponse.json({ success: true })
}
