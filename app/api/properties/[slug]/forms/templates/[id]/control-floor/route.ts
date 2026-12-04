import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { loadTemplate } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Continues the paper series: the next control number will be at least `next` (forms.manage). Numbers never go
 * back, so an existing number is never given twice.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const template = await loadTemplate(session.service, access.propertyId, id)
  if (!template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  const body = (await request.json().catch(() => ({}))) as { next?: unknown }
  if (!Number.isInteger(body.next) || (body.next as number) < 1 || (body.next as number) > 9_999_999_999) {
    return NextResponse.json({ error: 'Enter the next control number (a whole number).' }, { status: 400 })
  }
  const { data, error } = await session.service.rpc('set_form_control_floor', { p_template: id, p_next: body.next })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(session.service, {
    propertyId: access.propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'form_template.control_number_set',
    entityType: 'form_template',
    entityId: id,
    metadata: { name: template.name, next: data },
  })
  return NextResponse.json({ next: Number(data) })
}
