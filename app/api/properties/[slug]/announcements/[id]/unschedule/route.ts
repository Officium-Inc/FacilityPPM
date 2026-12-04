import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { authorizeAnnouncement } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** Turns a scheduled announcement back into a draft, while its time has not come (announcements.manage). */
export async function POST(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { announcement, propertyId } = access

  const { data, error } = await service
    .from('announcements')
    .update({ status: 'draft', publish_at: null, pinned: false, pinned_at: null, dispatch_claimed_at: null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('property_id', propertyId)
    .eq('status', 'published')
    .is('dispatched_at', null)
    .gt('publish_at', new Date().toISOString())
    .select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: 'Only a scheduled announcement that has not gone out can return to draft.' }, { status: 409 })

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'announcement.unscheduled',
    entityType: 'announcement',
    entityId: id,
    metadata: { title: announcement.title },
  })
  return NextResponse.json({ success: true })
}
