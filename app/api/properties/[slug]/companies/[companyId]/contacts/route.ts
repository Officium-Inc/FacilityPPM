import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { MAX_CONTACTS, parseContactInput } from '@/lib/company-profile'
import { COMPANY_CONTACT_COLUMNS, markSetupCompleteIfReady } from '@/lib/company-profile-server'

interface Params {
  params: Promise<{ slug: string; companyId: string }>
}

/** Adds an authorized representative or emergency contact to a company (companies.manage, D34). */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, companyId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'companies.manage')
  if (!access.ok) return access.response
  const { propertyId } = access

  const parsed = parseContactInput(await request.json().catch(() => null))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data: company } = await service
    .from('tenant_companies')
    .select('id, name')
    .eq('id', companyId)
    .eq('property_id', propertyId)
    .maybeSingle()
  if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 })

  const { data: existing } = await service
    .from('tenant_company_contacts')
    .select('sort_order')
    .eq('company_id', companyId)
    .eq('property_id', propertyId)
    .eq('kind', parsed.contact.kind)
  if ((existing?.length ?? 0) >= MAX_CONTACTS[parsed.contact.kind]) {
    return NextResponse.json({ error: `A company can have at most ${MAX_CONTACTS[parsed.contact.kind]} contacts of this type.` }, { status: 409 })
  }
  const sortOrder = Math.max(-1, ...(existing ?? []).map((row) => Number(row.sort_order) || 0)) + 1

  const { data: contact, error } = await service
    .from('tenant_company_contacts')
    .insert({ ...parsed.contact, property_id: propertyId, company_id: companyId, sort_order: sortOrder })
    .select(COMPANY_CONTACT_COLUMNS)
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'company.contact_added',
    entityType: 'tenant_company',
    entityId: companyId,
    metadata: { name: company.name, contact_name: parsed.contact.full_name, kind: parsed.contact.kind },
  })
  const setupCompleted = await markSetupCompleteIfReady(service, propertyId, companyId)

  return NextResponse.json({ contact, setupCompleted }, { status: 201 })
}
