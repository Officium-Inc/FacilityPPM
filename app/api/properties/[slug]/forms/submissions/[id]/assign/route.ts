import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { scopeOf } from '@/lib/authz/permissions'
import { notifyReviewerAssigned } from '@/lib/forms/notify'
import { authorizeSubmission, isEligibleReviewer, loadTemplate, logFormEvent } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** Assigns (or clears) the form's reviewer (forms.review at property scope). Body: `{ reviewerId: string | null }`. */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.review')
  if (!access.ok) return access.response
  const { actor, submission, propertyId } = access
  if (actor.kind !== 'member' || scopeOf(actor, 'forms.review') !== 'property') {
    return NextResponse.json({ error: 'Your role cannot assign reviewers.' }, { status: 403 })
  }

  const body = (await request.json().catch(() => ({}))) as { reviewerId?: unknown }
  const reviewerId = body.reviewerId === null ? null : body.reviewerId
  if (reviewerId !== null && !(await isEligibleReviewer(service, propertyId, reviewerId))) {
    return NextResponse.json({ error: 'Choose a member who can review forms.' }, { status: 400 })
  }
  if (submission.status === 'approved' || submission.status === 'rejected' || submission.status === 'cancelled') {
    return NextResponse.json({ error: 'This form is closed.' }, { status: 409 })
  }

  const { error } = await service.from('form_submissions').update({ reviewer_id: reviewerId, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: reviewer } = reviewerId ? await service.from('engineers').select('full_name').eq('id', reviewerId).maybeSingle() : { data: null }
  await logFormEvent(service, submission, { type: 'reviewer_assigned', actor, metadata: { reviewer: (reviewer?.full_name as string | undefined) ?? null } })
  if (typeof reviewerId === 'string' && reviewerId !== actor.engineerId) {
    const template = await loadTemplate(service, propertyId, submission.template_id)
    await notifyReviewerAssigned(service, submission, { templateName: template?.name ?? 'Form', reviewerId, by: actor.name })
  }
  return NextResponse.json({ success: true })
}
