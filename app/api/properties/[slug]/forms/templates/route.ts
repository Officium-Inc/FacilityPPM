import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseTemplateSchema, starterDocument } from '@/lib/forms/document'

interface Params {
  params: Promise<{ slug: string }>
}

/**
 * Creates a custom form (forms.manage, D38): a disabled draft to build and publish — a document form (`kind:
 * 'document'`, a starter document) or a field list (one field).
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const { actor, propertyId } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property create forms.' }, { status: 403 })

  const body = (await request.json().catch(() => ({}))) as { name?: unknown; kind?: unknown }
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, 120) : ''
  if (!name) return NextResponse.json({ error: 'Name the form.' }, { status: 400 })

  const starter = body.kind === 'document' ? parseTemplateSchema({ layout: 'document', page: { size: 'A4', orientation: 'portrait' }, document: starterDocument(name) }) : null
  if (starter && 'error' in starter) return NextResponse.json({ error: starter.error }, { status: 500 })
  const draftSchema = starter
    ? starter.schema
    : {
        schemaVersion: 1,
        layout: 'generic',
        page: { size: 'A4', orientation: 'portrait' },
        fields: [{ key: 'details', type: 'textarea', label: 'Details', required: true, lines: 4, maxLength: 4000 }],
      }

  const { data: template, error } = await session.service
    .from('form_templates')
    .insert({
      property_id: propertyId,
      kind: 'custom',
      name,
      draft_schema: draftSchema,
      created_by: actor.engineerId,
      sort_order: 100,
    })
    .select('id')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(session.service, { propertyId, userId: session.user.id, actor, action: 'form_template.created', entityType: 'form_template', entityId: template.id as string, metadata: { name, document: Boolean(starter) } })
  return NextResponse.json({ template: { id: template.id } }, { status: 201 })
}
