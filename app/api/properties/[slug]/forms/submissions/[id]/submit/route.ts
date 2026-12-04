import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { tenantSetupBlock } from '@/lib/company-profile-server'
import { notifyFormSubmitted } from '@/lib/forms/notify'
import { formatControlNo, validateFormData } from '@/lib/forms/schema'
import { authorizeSubmission, FILE_COLUMNS, loadTemplate, loadVersion, logFormEvent, type FileRow, type SubmissionRow } from '@/lib/forms/server'
import { nextStatus } from '@/lib/forms/status'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Submits the form for review (forms.submit, D38). Body: `{ data }` (the latest answers). Every required field,
 * rule and supporting document is checked; the first submission gets the template's next control number; each
 * submission is a new revision (the reviewers' "seen" starts over).
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.submit')
  if (!access.ok) return access.response
  const { submission, actor, propertyId } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only tenant members submit forms.' }, { status: 403 })
  const blocked = await tenantSetupBlock(service, actor)
  if (blocked) return blocked
  if (nextStatus(submission, 'submit', 'tenant') !== 'pending') return NextResponse.json({ error: 'This form was already submitted.' }, { status: 409 })

  const [version, template, { data: fileRows }, { data: company }] = await Promise.all([
    loadVersion(service, submission.version_id),
    loadTemplate(service, propertyId, submission.template_id),
    service.from('form_submission_files').select(FILE_COLUMNS).eq('submission_id', id),
    service.from('tenant_companies').select('name').eq('id', submission.company_id).maybeSingle(),
  ])
  if (!version || !template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  const body = (await request.json().catch(() => ({}))) as { data?: unknown }
  const { data, errors } = validateFormData(version.schema, body.data ?? submission.data, { mode: 'submit', actor: 'tenant', base: submission.data })
  const files = (fileRows ?? []) as FileRow[]
  for (const document of version.required_documents ?? []) {
    if (document.required && !files.some((file) => file.requirement_key === document.key)) errors[`document:${document.key}`] = `Attach ${document.label}.`
  }
  if (Object.keys(errors).length) {
    return NextResponse.json({ error: 'Please complete the highlighted fields.', errors }, { status: 400 })
  }

  let controlNo = submission.control_no
  if (!controlNo) {
    const { data: next, error } = await service.rpc('next_form_control_number', { p_template: template.id })
    if (error || next === null) return NextResponse.json({ error: 'The control number could not be assigned. Try again.' }, { status: 500 })
    controlNo = formatControlNo(Number(next), { prefix: template.control_prefix, digits: template.control_digits })
  }

  const now = new Date().toISOString()
  const revision = submission.revision + 1
  const { data: updated, error } = await service
    .from('form_submissions')
    .update({
      data,
      status: 'pending',
      revision,
      control_no: controlNo,
      submitted_by: actor.engineerId,
      submitted_at: now,
      first_submitted_at: submission.first_submitted_at ?? now,
      seen_at: null,
      seen_by: null,
      seen_by_name: null,
      decided_by: null,
      decided_by_name: null,
      decided_at: null,
      updated_at: now,
    })
    .eq('id', id)
    .eq('status', submission.status)
    .eq('revision', submission.revision)
    .select('*')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!updated?.length) return NextResponse.json({ error: 'This form was submitted or changed meanwhile. Reload the page.' }, { status: 409 })
  const saved = updated[0] as SubmissionRow

  await service.from('form_submission_revisions').insert({
    submission_id: id,
    property_id: propertyId,
    revision,
    data,
    files: files.map((file) => ({ id: file.id, requirement_key: file.requirement_key, file_name: file.file_name, file_url: file.file_url })),
    submitted_by: actor.engineerId,
    submitted_by_name: actor.name.slice(0, 120),
  })
  const resubmitted = submission.status === 'returned'
  await logFormEvent(service, saved, { type: resubmitted ? 'resubmitted' : 'submitted', actor, revision })
  await notifyFormSubmitted(service, saved, { templateName: template.name, companyName: (company?.name as string | undefined) ?? 'A tenant', resubmitted })

  return NextResponse.json({ success: true, controlNo, revision })
}
