import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { BUILTIN_FORMS, isBuiltinFormKey } from '@/lib/forms/builtin'
import { parseTemplateSchema } from '@/lib/forms/document'
import { parseRequiredDocuments } from '@/lib/forms/schema'
import { isEligibleReviewer, loadTemplate, templateDocumentOptions } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DRAFT_KEYS = new Set(['draftSchema', 'draftOverrides', 'draftDocuments'])
const DRAFT_AUDIT_WINDOW_MS = 30 * 60 * 1000

/**
 * Changes a form template's settings (forms.manage, D38): name, description, instructions, enabled, who can start
 * it, audience, default reviewer, control numbers, archive; and the draft of its next version (custom fields,
 * built-in required-field choices, supporting documents), published separately.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const { actor, propertyId } = access
  const template = await loadTemplate(service, propertyId, id)
  if (!template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const updates: Record<string, unknown> = {}
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

  if ('name' in body) {
    const name = text(body.name, 120).replace(/\s+/g, ' ')
    if (!name) return NextResponse.json({ error: 'Name the form.' }, { status: 400 })
    updates.name = name
  }
  if ('description' in body) updates.description = text(body.description, 500) || null
  if ('instructions' in body) updates.instructions = text(body.instructions, 4000) || null
  for (const [key, column] of [['isEnabled', 'is_enabled'], ['tenantCanStart', 'tenant_can_start']] as const) {
    if (key in body) {
      if (typeof body[key] !== 'boolean') return NextResponse.json({ error: 'Invalid settings.' }, { status: 400 })
      updates[column] = body[key]
    }
  }
  if (updates.is_enabled === true && !template.current_version_id) {
    return NextResponse.json({ error: 'Publish the form before enabling it.' }, { status: 409 })
  }
  if ('archived' in body) {
    if (typeof body.archived !== 'boolean') return NextResponse.json({ error: 'Invalid settings.' }, { status: 400 })
    updates.archived_at = body.archived ? new Date().toISOString() : null
    if (body.archived) updates.is_enabled = false
  }
  if ('defaultReviewerId' in body) {
    if (body.defaultReviewerId === null || body.defaultReviewerId === '') updates.default_reviewer_id = null
    else if (await isEligibleReviewer(service, propertyId, body.defaultReviewerId)) updates.default_reviewer_id = body.defaultReviewerId
    else return NextResponse.json({ error: 'Choose a member who can review forms.' }, { status: 400 })
  }
  if ('controlPrefix' in body) {
    const prefix = text(body.controlPrefix, 10).toUpperCase()
    if (!/^[A-Z0-9-]{0,10}$/.test(prefix)) return NextResponse.json({ error: 'The prefix may use letters, digits and dashes (up to 10).' }, { status: 400 })
    updates.control_prefix = prefix
  }
  if ('controlDigits' in body) {
    if (!Number.isInteger(body.controlDigits) || (body.controlDigits as number) < 3 || (body.controlDigits as number) > 10) {
      return NextResponse.json({ error: 'Control numbers have 3 to 10 digits.' }, { status: 400 })
    }
    updates.control_digits = body.controlDigits
  }
  if ('draftSchema' in body) {
    if (template.kind !== 'custom') return NextResponse.json({ error: 'The fields of a built-in form cannot change.' }, { status: 400 })
    // A field list or a document form (D38); document images must be this template's own uploads
    const parsed = parseTemplateSchema(body.draftSchema, templateDocumentOptions(template))
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    updates.draft_schema = parsed.schema
  }
  if ('draftOverrides' in body) {
    if (template.kind !== 'builtin' || !isBuiltinFormKey(template.builtin_key)) return NextResponse.json({ error: 'Only built-in forms have required-field choices.' }, { status: 400 })
    const input = body.draftOverrides as { required?: unknown } | null
    const required: Record<string, boolean> = {}
    const editable = new Set(BUILTIN_FORMS[template.builtin_key].schema.fields.filter((field) => !field.locked && field.type !== 'section' && field.filledBy !== 'staff').map((field) => field.key))
    if (input && typeof input.required === 'object' && input.required) {
      for (const [key, value] of Object.entries(input.required as Record<string, unknown>)) if (editable.has(key) && typeof value === 'boolean') required[key] = value
    }
    updates.draft_overrides = { required }
  }
  if ('draftDocuments' in body) {
    const parsed = parseRequiredDocuments(body.draftDocuments)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    updates.draft_documents = parsed.documents
  }

  let companyIds: string[] | null = null
  if ('audienceType' in body) {
    if (body.audienceType !== 'all' && body.audienceType !== 'companies') return NextResponse.json({ error: 'Choose who can use the form.' }, { status: 400 })
    updates.audience_type = body.audienceType
    if (body.audienceType === 'companies') {
      if (!Array.isArray(body.companyIds) || !body.companyIds.every((value) => typeof value === 'string' && UUID.test(value))) {
        return NextResponse.json({ error: 'Choose the companies.' }, { status: 400 })
      }
      companyIds = [...new Set(body.companyIds as string[])]
      if (companyIds.length === 0) return NextResponse.json({ error: 'Choose at least one company.' }, { status: 400 })
      const { data } = await service.from('tenant_companies').select('id').eq('property_id', propertyId).in('id', companyIds)
      if ((data?.length ?? 0) !== companyIds.length) return NextResponse.json({ error: 'Some companies are not tenants of this property.' }, { status: 400 })
    } else {
      companyIds = []
    }
  }

  if (Object.keys(updates).length === 0 && companyIds === null) return NextResponse.json({ error: 'Nothing to update.' }, { status: 400 })
  updates.updated_at = new Date().toISOString()
  const { error } = await service.from('form_templates').update(updates).eq('id', id).eq('property_id', propertyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  if (companyIds !== null) {
    await service.from('form_template_companies').delete().eq('template_id', id)
    if (companyIds.length) {
      const { error: audienceError } = await service
        .from('form_template_companies')
        .insert(companyIds.map((companyId) => ({ template_id: id, property_id: propertyId, company_id: companyId })))
      if (audienceError) return NextResponse.json({ error: audienceError.message }, { status: 500 })
    }
  }

  // The document editor saves the draft as you type: draft-only changes are logged once per 30 minutes per person
  // (publishing is always logged)
  const draftOnly = Object.keys(body).every((key) => DRAFT_KEYS.has(key))
  if (draftOnly) {
    const { data: recent } = await service
      .from('audit_log')
      .select('id')
      .eq('property_id', propertyId)
      .eq('user_id', session.user.id)
      .eq('action', 'form_template.updated')
      .eq('entity_id', id)
      .gte('created_at', new Date(Date.now() - DRAFT_AUDIT_WINDOW_MS).toISOString())
      .limit(1)
      .maybeSingle()
    if (recent) return NextResponse.json({ success: true })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'form_template.updated',
    entityType: 'form_template',
    entityId: id,
    metadata: { name: (updates.name as string | undefined) ?? template.name, changed: Object.keys(body) },
  })
  return NextResponse.json({ success: true })
}
