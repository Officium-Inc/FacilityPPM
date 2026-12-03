import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseContactInput, type ContactKind } from '@/lib/company-profile'
import { COMPANY_CONTACT_COLUMNS, markSetupCompleteIfReady } from '@/lib/company-profile-server'

interface Params {
  params: Promise<{ slug: string; companyId: string; contactId: string }>
}

async function loadContact(
  service: SupabaseClient,
  propertyId: string,
  companyId: string,
  contactId: string
) {
  const [{ data }, { data: company }] = await Promise.all([
    service
      .from('tenant_company_contacts')
      .select('id, kind, full_name')
      .eq('id', contactId)
      .eq('company_id', companyId)
      .eq('property_id', propertyId)
      .maybeSingle(),
    service.from('tenant_companies').select('name').eq('id', companyId).eq('property_id', propertyId).maybeSingle(),
  ])
  if (!data || !company) return null
  return { id: data.id as string, kind: data.kind as ContactKind, fullName: data.full_name as string, companyName: company.name as string }
}

/** Edits a company contact; its type stays the same (companies.manage, D34). */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, companyId, contactId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'companies.manage')
  if (!access.ok) return access.response
  const { propertyId } = access

  const current = await loadContact(service, propertyId, companyId, contactId)
  if (!current) return NextResponse.json({ error: 'Contact not found.' }, { status: 404 })

  const parsed = parseContactInput(await request.json().catch(() => null), current.kind)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data: contact, error } = await service
    .from('tenant_company_contacts')
    .update({ ...parsed.contact, updated_at: new Date().toISOString() })
    .eq('id', contactId)
    .eq('company_id', companyId)
    .eq('property_id', propertyId)
    .select(COMPANY_CONTACT_COLUMNS)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!contact) return NextResponse.json({ error: 'Contact not found.' }, { status: 404 })

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'company.contact_updated',
    entityType: 'tenant_company',
    entityId: companyId,
    metadata: { name: current.companyName, contact_name: parsed.contact.full_name, kind: current.kind },
  })
  const setupCompleted = await markSetupCompleteIfReady(service, propertyId, companyId)

  return NextResponse.json({ contact, setupCompleted })
}

/** Removes a company contact (companies.manage, D34). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, companyId, contactId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'companies.manage')
  if (!access.ok) return access.response
  const { propertyId } = access

  const current = await loadContact(service, propertyId, companyId, contactId)
  if (!current) return NextResponse.json({ error: 'Contact not found.' }, { status: 404 })

  const { error } = await service
    .from('tenant_company_contacts')
    .delete()
    .eq('id', contactId)
    .eq('company_id', companyId)
    .eq('property_id', propertyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'company.contact_removed',
    entityType: 'tenant_company',
    entityId: companyId,
    metadata: { name: current.companyName, contact_name: current.fullName, kind: current.kind },
  })

  return NextResponse.json({ success: true })
}
