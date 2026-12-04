import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { loadTemplate, publishTemplateVersion } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** Publishes the template's draft as a new version (forms.manage). Forms already started keep their version. */
export async function POST(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const template = await loadTemplate(session.service, access.propertyId, id)
  if (!template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  const result = await publishTemplateVersion(session.service, template, access.actor.kind === 'member' ? access.actor.engineerId : null)
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 })

  await logAudit(session.service, {
    propertyId: access.propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'form_template.published',
    entityType: 'form_template',
    entityId: id,
    metadata: { name: template.name, version: result.version },
  })
  return NextResponse.json({ success: true, version: result.version })
}
