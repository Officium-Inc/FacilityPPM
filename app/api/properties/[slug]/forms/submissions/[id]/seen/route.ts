import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { authorizeSubmission, logFormEvent } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Records that a reviewer opened the submitted form (D38): the first staff member to open a revision is kept
 * (time and name); it never changes the form's status. Sent by the browser when the page is shown, never during
 * prefetch. Platform Admin views are not recorded.
 */
export async function POST(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.view')
  if (!access.ok) return access.response
  const { actor, submission } = access
  if (actor.kind !== 'member' || actor.portal !== 'staff' || submission.status !== 'pending') return NextResponse.json({ seen: false })
  if (submission.seen_at) return NextResponse.json({ seen: true })

  // One "seen" per revision (unique index): a second opener changes nothing
  const recorded = await logFormEvent(service, submission, { type: 'seen', actor })
  if (!recorded) return NextResponse.json({ seen: true })
  await service
    .from('form_submissions')
    .update({ seen_at: new Date().toISOString(), seen_by: actor.engineerId, seen_by_name: actor.name.slice(0, 120) })
    .eq('id', id)
    .eq('revision', submission.revision)
    .is('seen_at', null)
  return NextResponse.json({ seen: true })
}
