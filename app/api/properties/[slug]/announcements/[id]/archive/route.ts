import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { authorizeAnnouncement } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Archives a published announcement (it leaves the tenants' feed) or restores it (announcements.manage).
 * Body: `{ archived: boolean }`.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { announcement, propertyId } = access

  const body = (await request.json().catch(() => ({}))) as { archived?: unknown }
  if (typeof body.archived !== 'boolean') return NextResponse.json({ error: 'archived must be true or false.' }, { status: 400 })
  const now = new Date().toISOString()

  const { data, error } = await service
    .from('announcements')
    .update(
      body.archived
        ? { status: 'archived', archived_at: now, pinned: false, pinned_at: null, updated_at: now }
        : { status: 'published', archived_at: null, updated_at: now }
    )
    .eq('id', id)
    .eq('property_id', propertyId)
    .eq('status', body.archived ? 'published' : 'archived')
    .select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) {
    return NextResponse.json({ error: body.archived ? 'Only a published announcement can be archived.' : 'This announcement is not archived.' }, { status: 409 })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: body.archived ? 'announcement.archived' : 'announcement.unarchived',
    entityType: 'announcement',
    entityId: id,
    metadata: { title: announcement.title },
  })
  return NextResponse.json({ success: true })
}
