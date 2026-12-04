import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { notifyFormDecision } from '@/lib/forms/notify'
import { validateFormData } from '@/lib/forms/schema'
import { authorizeSubmission, loadTemplate, loadVersion, logFormEvent, type SubmissionRow } from '@/lib/forms/server'
import { isDecisionAction, nextStatus, remarksRequired } from '@/lib/forms/status'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const EVENT = { approve: 'approved', return: 'returned', reject: 'rejected' } as const

/**
 * Approves, returns or rejects a submitted form (forms.review, D38). Body: `{ action, remarks?, data? }`; remarks
 * are required to return or reject; `data` holds the staff fields (operator, issued by…). Conditional on the form
 * still pending at the same revision, so one decision wins.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.review')
  if (!access.ok) return access.response
  const { actor, submission, propertyId } = access
  if (actor.kind !== 'member' || actor.portal !== 'staff') return NextResponse.json({ error: 'Only staff review forms.' }, { status: 403 })

  const body = (await request.json().catch(() => ({}))) as { action?: unknown; remarks?: unknown; data?: unknown }
  if (!isDecisionAction(body.action)) return NextResponse.json({ error: 'Choose approve, return or reject.' }, { status: 400 })
  const action = body.action
  const remarks = typeof body.remarks === 'string' ? body.remarks.trim().slice(0, 2000) : ''
  if (remarksRequired(action) && !remarks) {
    return NextResponse.json({ error: action === 'return' ? 'Tell the tenant what to change.' : 'Give the reason for rejecting.' }, { status: 400 })
  }
  const status = nextStatus(submission, action, 'staff')
  if (!status || status === 'deleted') return NextResponse.json({ error: 'This form is not waiting for review.' }, { status: 409 })

  const [version, template] = await Promise.all([loadVersion(service, submission.version_id), loadTemplate(service, propertyId, submission.template_id)])
  if (!version || !template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })
  const { data, errors } = validateFormData(version.schema, body.data ?? {}, { mode: 'draft', actor: 'staff', base: submission.data })
  if (Object.keys(errors).length) return NextResponse.json({ error: 'Check the highlighted fields.', errors }, { status: 400 })

  const now = new Date().toISOString()
  const { data: updated, error } = await service
    .from('form_submissions')
    .update({
      status,
      data,
      decided_by: actor.engineerId,
      decided_by_name: actor.name.slice(0, 120),
      decided_at: now,
      decision_remarks: remarks || null,
      // A returned form may be reminded again before its deadline
      ...(status === 'returned' ? { reminder_sent_at: null } : {}),
      updated_at: now,
    })
    .eq('id', id)
    .eq('status', 'pending')
    .eq('revision', submission.revision)
    .select('*')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!updated?.length) return NextResponse.json({ error: 'Another reviewer decided meanwhile. Reload the page.' }, { status: 409 })
  const saved = updated[0] as SubmissionRow

  await logFormEvent(service, saved, { type: EVENT[action], actor, remarks: remarks || null })
  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: `form.${EVENT[action]}`,
    entityType: 'form_submission',
    entityId: id,
    metadata: { form: template.name, control_no: submission.control_no, remarks: remarks || undefined },
  })
  await notifyFormDecision(service, saved, { templateName: template.name, action, remarks: remarks || null, reviewerName: actor.name })
  return NextResponse.json({ success: true, status })
}
