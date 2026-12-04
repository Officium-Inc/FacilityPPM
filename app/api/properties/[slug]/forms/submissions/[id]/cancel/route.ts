import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { notifyFormCancelled } from '@/lib/forms/notify'
import { authorizeSubmission, loadTemplate, logFormEvent, type SubmissionRow } from '@/lib/forms/server'
import { nextStatus } from '@/lib/forms/status'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** Cancels a requested form that is no longer needed (forms.request: the property, or the requester). */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.request')
  if (!access.ok) return access.response
  const { actor, submission, propertyId } = access
  if (actor.kind !== 'member' || actor.portal !== 'staff') return NextResponse.json({ error: 'Only staff cancel form requests.' }, { status: 403 })
  if (nextStatus(submission, 'cancel', 'staff') !== 'cancelled') return NextResponse.json({ error: 'Only open form requests can be cancelled.' }, { status: 409 })

  const body = (await request.json().catch(() => ({}))) as { reason?: unknown }
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 2000) : ''
  const { data: updated, error } = await service
    .from('form_submissions')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', submission.status)
    .eq('revision', submission.revision)
    .select('*')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!updated?.length) return NextResponse.json({ error: 'This form changed meanwhile. Reload the page.' }, { status: 409 })

  await logFormEvent(service, updated[0] as SubmissionRow, { type: 'cancelled', actor, remarks: reason || null })
  const template = await loadTemplate(service, propertyId, submission.template_id)
  await notifyFormCancelled(service, updated[0] as SubmissionRow, { templateName: template?.name ?? 'Form', by: actor.name })
  return NextResponse.json({ success: true })
}
