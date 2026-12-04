import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { MAX_PINNED } from '@/lib/announcements/input'
import { authorizeAnnouncement } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** Pins a published announcement to the top of the tenants' feed, or unpins it (announcements.manage). */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { announcement, propertyId } = access

  const body = (await request.json().catch(() => ({}))) as { pinned?: unknown }
  if (typeof body.pinned !== 'boolean') return NextResponse.json({ error: 'pinned must be true or false.' }, { status: 400 })
  if (body.pinned && announcement.status !== 'published') {
    return NextResponse.json({ error: 'Only a published or scheduled announcement can be pinned.' }, { status: 409 })
  }
  if (body.pinned && !announcement.pinned) {
    const { count } = await service
      .from('announcements')
      .select('id', { count: 'exact', head: true })
      .eq('property_id', propertyId)
      .eq('status', 'published')
      .eq('pinned', true)
    if ((count ?? 0) >= MAX_PINNED) {
      return NextResponse.json({ error: `At most ${MAX_PINNED} announcements can be pinned. Unpin one first.` }, { status: 409 })
    }
  }

  const { error } = await service
    .from('announcements')
    .update({ pinned: body.pinned, pinned_at: body.pinned ? new Date().toISOString() : null })
    .eq('id', id)
    .eq('property_id', propertyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: body.pinned ? 'announcement.pinned' : 'announcement.unpinned',
    entityType: 'announcement',
    entityId: id,
    metadata: { title: announcement.title },
  })
  return NextResponse.json({ success: true })
}
