import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { loadComments } from '@/lib/announcements/feed'
import { authorizeAnnouncement } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string; id: string; commentId: string }>
}

const STATUS = { hide: 'hidden', unhide: 'visible', remove: 'removed' } as const

/**
 * Hides, shows again or removes a comment (announcements.moderate, D35), while moderation is turned on.
 * Body: `{ action: 'hide' | 'unhide' | 'remove', reason? }`. The author keeps seeing a hidden comment with the reason.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id, commentId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.moderate')
  if (!access.ok) return access.response
  const { actor, settings, propertyId, announcement } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property moderate comments.' }, { status: 403 })
  if (!settings.moderationEnabled) return NextResponse.json({ error: 'Comment moderation is turned off in Announcement Settings.' }, { status: 403 })

  const input = (await request.json().catch(() => ({}))) as { action?: unknown; reason?: unknown }
  if (input.action !== 'hide' && input.action !== 'unhide' && input.action !== 'remove') {
    return NextResponse.json({ error: 'Choose hide, unhide or remove.' }, { status: 400 })
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 500) : ''

  const { data: comment } = await service
    .from('announcement_comments')
    .select('id, author_name, status')
    .eq('id', commentId)
    .eq('announcement_id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!comment) return NextResponse.json({ error: 'Comment not found.' }, { status: 404 })
  if (comment.status === 'removed') return NextResponse.json({ error: 'This comment was removed.' }, { status: 409 })

  const status = STATUS[input.action]
  const { error } = await service
    .from('announcement_comments')
    .update({
      status,
      moderated_by: actor.engineerId,
      moderated_at: new Date().toISOString(),
      moderation_reason: status === 'visible' ? null : reason || null,
    })
    .eq('id', commentId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: `announcement.comment_${input.action === 'unhide' ? 'shown' : status}`,
    entityType: 'announcement',
    entityId: id,
    metadata: { title: announcement.title, comment_author: comment.author_name, reason: reason || undefined },
  })

  const comments = await loadComments(service, announcement, access)
  return NextResponse.json({ comments })
}
