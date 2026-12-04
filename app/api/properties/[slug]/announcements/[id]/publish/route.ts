import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { dispatchAnnouncement, sendPendingAnnouncementEmails } from '@/lib/announcements/dispatch'
import { parsePublishAt, publishBlocker } from '@/lib/announcements/input'
import { authorizeAnnouncement, loadAudienceTargets } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Publishes a draft now or schedules it (announcements.manage, D35). Body: `{ publishAt?: ISO }`. Tenants see it
 * once publish_at has passed; a post published now is sent out (bell, first email batch) right away, a scheduled
 * one by /api/cron/dispatch.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { announcement, propertyId, actor } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property publish announcements.' }, { status: 403 })
  if (announcement.status !== 'draft') return NextResponse.json({ error: 'This announcement is already published.' }, { status: 409 })

  const body = (await request.json().catch(() => ({}))) as { publishAt?: unknown }
  const timing = parsePublishAt(body.publishAt)
  if ('error' in timing) return NextResponse.json({ error: timing.error }, { status: 400 })

  const targets = (await loadAudienceTargets(service, [announcement])).get(id)
  const blocker = publishBlocker({
    title: announcement.title,
    body: announcement.body,
    audience_type: announcement.audience_type,
    companyCount: targets?.companyIds.length ?? 0,
    floorCount: targets?.floorIds.length ?? 0,
  })
  if (blocker) return NextResponse.json({ error: blocker }, { status: 400 })

  const now = Date.now()
  const immediate = Date.parse(timing.publishAt) <= now
  const { data: published, error } = await service
    .from('announcements')
    .update({
      status: 'published',
      publish_at: timing.publishAt,
      published_by: actor.engineerId,
      author_name: actor.name,
      dispatched_at: null,
      // Published now: claimed by this request, so the scheduler does not send it a second time meanwhile
      dispatch_claimed_at: immediate ? new Date(now).toISOString() : null,
      archived_at: null,
      updated_at: new Date(now).toISOString(),
      updated_by: actor.engineerId,
    })
    .eq('id', id)
    .eq('property_id', propertyId)
    .eq('status', 'draft')
    .select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!published?.length) return NextResponse.json({ error: 'This announcement was published meanwhile.' }, { status: 409 })

  let recipients = 0
  if (immediate) {
    recipients = await dispatchAnnouncement(service, id)
    if (announcement.channels !== 'portal') await sendPendingAnnouncementEmails(service, { maxRecipients: 50 })
  }

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: immediate ? 'announcement.published' : 'announcement.scheduled',
    entityType: 'announcement',
    entityId: id,
    metadata: { title: announcement.title, publish_at: timing.publishAt, audience: announcement.audience_type, channels: announcement.channels },
  })

  return NextResponse.json({ success: true, scheduled: !immediate, publishAt: timing.publishAt, recipients })
}
