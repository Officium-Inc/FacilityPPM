import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { tenantSetupBlock } from '@/lib/company-profile-server'
import { engagementForClient, loadComments } from '@/lib/announcements/feed'
import { authorizeAnnouncement } from '@/lib/announcements/server'
import { canSeeComment, isLive } from '@/lib/announcements/visibility'
import { notify, staffLink, tenantLink, type NotificationInput } from '@/lib/notifications'
import { loadMembersWithPermission } from '@/lib/property-roles'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const MAX_COMMENT_LENGTH = 2000

/** The announcement's comments as the caller may see them (announcements.view, D35). */
export async function GET(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.view')
  if (!access.ok) return access.response
  const comments = await loadComments(session.service, access.announcement, access)
  return NextResponse.json({ comments }, { headers: { 'Cache-Control': 'private, no-store' } })
}

/**
 * Posts a comment or a reply (announcements.engage) when the announcement's engagement allows comments (and
 * replies). Body: `{ body, parentId? }`. Staff comment as the property management office.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.engage')
  if (!access.ok) return access.response
  const { actor, announcement, settings, viewer, propertyId } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members comment on announcements.' }, { status: 403 })
  const blocked = await tenantSetupBlock(service, actor)
  if (blocked) return blocked

  const engagement = engagementForClient(settings, announcement, actor)
  if (!isLive(announcement) || !engagement.comments) {
    return NextResponse.json({ error: 'Comments are turned off for this announcement.' }, { status: 403 })
  }

  const input = (await request.json().catch(() => ({}))) as { body?: unknown; parentId?: unknown }
  const text = typeof input.body === 'string' ? input.body.trim() : ''
  if (!text) return NextResponse.json({ error: 'Write a comment.' }, { status: 400 })
  if (text.length > MAX_COMMENT_LENGTH) return NextResponse.json({ error: `Comments are limited to ${MAX_COMMENT_LENGTH} characters.` }, { status: 400 })

  let parent: { id: string; author_engineer_id: string | null; author_company_id: string | null; status: 'visible' | 'hidden' | 'removed'; deleted_at: string | null } | null = null
  if (input.parentId !== undefined && input.parentId !== null) {
    if (!engagement.replies) return NextResponse.json({ error: 'Replies are turned off.' }, { status: 403 })
    if (typeof input.parentId !== 'string') return NextResponse.json({ error: 'Invalid reply.' }, { status: 400 })
    const { data } = await service
      .from('announcement_comments')
      .select('id, parent_id, author_engineer_id, author_company_id, status, deleted_at')
      .eq('id', input.parentId)
      .eq('announcement_id', id)
      .maybeSingle()
    // Replies are one level deep, to a comment the author can see
    if (!data || data.parent_id || data.deleted_at || data.status !== 'visible' || !canSeeComment(data, viewer, settings.crossCompanyVisibility)) {
      return NextResponse.json({ error: 'This comment cannot be replied to.' }, { status: 404 })
    }
    parent = data
  }

  const authorCompanyId = actor.portal === 'tenant' ? actor.companyId : null
  const { data: comment, error } = await service
    .from('announcement_comments')
    .insert({
      announcement_id: id,
      property_id: propertyId,
      parent_id: parent?.id ?? null,
      author_engineer_id: actor.engineerId,
      author_company_id: authorCompanyId,
      author_name: actor.name.slice(0, 120),
      body: text,
    })
    .select('id')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Notifications: the parent's author (if they can see the reply) and the announcement managers (tenant comments)
  const notifications: NotificationInput[] = []
  const excerpt = text.length > 140 ? `${text.slice(0, 137)}…` : text
  if (parent?.author_engineer_id && parent.author_engineer_id !== actor.engineerId && settings.notifyOnReply) {
    const parentViewer = parent.author_company_id
      ? { kind: 'tenant' as const, companyId: parent.author_company_id, engineerId: parent.author_engineer_id }
      : { kind: 'staff' as const }
    const reply = { author_company_id: authorCompanyId, author_engineer_id: actor.engineerId, status: 'visible' as const, deleted_at: null }
    if (canSeeComment(reply, parentViewer, settings.crossCompanyVisibility)) {
      notifications.push({
        propertyId,
        engineerId: parent.author_engineer_id,
        type: 'comment',
        title: `${actor.name} replied to your comment`,
        message: excerpt,
        link: parent.author_company_id ? tenantLink(slug, `announcements/${id}`) : staffLink(slug, `announcements/${id}`),
        dedupeKey: `ann-comment:${comment.id}`,
      })
    }
  }
  if (actor.portal === 'tenant' && settings.notifyStaffOnComment) {
    const managers = await loadMembersWithPermission(service, propertyId, 'announcements.manage', { portal: 'staff' })
    for (const manager of managers) {
      if (manager.id === parent?.author_engineer_id) continue
      notifications.push({
        propertyId,
        engineerId: manager.id,
        type: 'comment',
        title: `New comment on "${announcement.title}"`,
        message: `${actor.name}: ${excerpt}`,
        link: staffLink(slug, `announcements/${id}`),
        dedupeKey: `ann-comment:${comment.id}`,
      })
    }
  }
  if (notifications.length) await notify(service, notifications)

  const comments = await loadComments(service, announcement, access)
  return NextResponse.json({ comments }, { status: 201 })
}
