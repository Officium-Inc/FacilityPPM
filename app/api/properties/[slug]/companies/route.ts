import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseCompanyProfileInput } from '@/lib/company-profile'

interface Params {
  params: Promise<{ slug: string }>
}

/** Adds a tenant company (companies.manage, D5). Any profile fields may be filled now or later. */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'companies.manage')
  if (!access.ok) return access.response

  const body = await request.json().catch(() => ({}))
  const parsed = parseCompanyProfileInput(body, { partial: true })
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (!parsed.fields.name) return NextResponse.json({ error: 'Company name is required.' }, { status: 400 })

  const { data: company, error } = await session.service
    .from('tenant_companies')
    .insert({ ...parsed.fields, property_id: access.propertyId })
    .select('*')
    .single()

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'A company with this name already exists.' }, { status: 409 })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await logAudit(session.service, {
    propertyId: access.propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'company.created',
    entityType: 'tenant_company',
    entityId: company.id as string,
    metadata: { name: company.name },
  })

  return NextResponse.json({ company }, { status: 201 })
}
