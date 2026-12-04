import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { tenantSetupBlock } from '@/lib/company-profile-server'
import { applyPrefill } from '@/lib/forms/schema'
import { isTemplateOfferedTo, loadPrefillContext, loadTemplate, loadVersion, logFormEvent, type SubmissionRow } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string }>
}

/** Starts a form for the tenant's company (forms.submit, D38): a draft prefilled with the company's details. */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'forms.submit')
  if (!access.ok) return access.response
  const { actor, propertyId } = access
  if (actor.kind !== 'member' || !actor.companyId) return NextResponse.json({ error: 'Only tenant members fill in forms.' }, { status: 403 })
  const blocked = await tenantSetupBlock(service, actor)
  if (blocked) return blocked

  const body = (await request.json().catch(() => ({}))) as { templateId?: unknown }
  const template = typeof body.templateId === 'string' ? await loadTemplate(service, propertyId, body.templateId) : null
  if (!template || !template.tenant_can_start || !(await isTemplateOfferedTo(service, template, actor.companyId))) {
    return NextResponse.json({ error: 'This form is not available.' }, { status: 404 })
  }
  const version = template.current_version_id ? await loadVersion(service, template.current_version_id) : null
  if (!version) return NextResponse.json({ error: 'This form is not available.' }, { status: 404 })

  const context = await loadPrefillContext(service, propertyId, actor.companyId, { name: actor.name, email: actor.email ?? '', engineerId: actor.engineerId })
  const { data: submission, error } = await service
    .from('form_submissions')
    .insert({
      property_id: propertyId,
      company_id: actor.companyId,
      template_id: template.id,
      version_id: version.id,
      origin: 'tenant',
      status: 'draft',
      data: applyPrefill(version.schema, context),
      reviewer_id: template.default_reviewer_id,
      created_by: actor.engineerId,
    })
    .select('id, property_id, revision')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logFormEvent(service, submission as Pick<SubmissionRow, 'id' | 'property_id' | 'revision'>, { type: 'created', actor })
  return NextResponse.json({ submission: { id: submission.id } }, { status: 201 })
}
