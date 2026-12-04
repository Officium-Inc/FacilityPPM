import type { SupabaseClient } from '@supabase/supabase-js'
import type { Actor } from '@/lib/authz/actor'
import { can } from '@/lib/authz/permissions'
import { ANNOUNCEMENT_COLUMNS, bodyForClient, loadAttachments, type AnnouncementRow } from './server'
import type { ClientComment, ClientEngagement, FeedCursor, FeedItem, FeedPage } from './types'

export type { ClientComment, ClientEngagement, FeedCursor, FeedItem, FeedPage }
import { isReactionType, type AnnouncementSettings, type ReactionType } from './settings'
import { canSeeComment, canSeeReaction, resolveEngagement, type CommentViewer } from './visibility'

/** The Tenant Portal Home feed and the comment threads (D35). Server-only; callers authorize first. */

type Service = SupabaseClient

export const FEED_PAGE_SIZE = 10

interface EngagementRows {
  reactions: Array<{ announcement_id: string; engineer_id: string; company_id: string | null; reaction: string }>
  comments: Array<{ announcement_id: string; author_engineer_id: string | null; author_company_id: string | null; status: 'visible' | 'hidden' | 'removed'; deleted_at: string | null }>
  reads: Set<string>
}

async function loadEngagementRows(service: Service, ids: string[], engineerId: string | null): Promise<EngagementRows> {
  if (ids.length === 0) return { reactions: [], comments: [], reads: new Set() }
  const [{ data: reactions }, { data: comments }, { data: reads }] = await Promise.all([
    service.from('announcement_reactions').select('announcement_id, engineer_id, company_id, reaction').in('announcement_id', ids),
    service.from('announcement_comments').select('announcement_id, author_engineer_id, author_company_id, status, deleted_at').in('announcement_id', ids),
    engineerId
      ? service.from('announcement_reads').select('announcement_id').eq('engineer_id', engineerId).in('announcement_id', ids)
      : Promise.resolve({ data: [] as Array<{ announcement_id: string }> }),
  ])
  return {
    reactions: (reactions ?? []) as EngagementRows['reactions'],
    comments: (comments ?? []) as EngagementRows['comments'],
    reads: new Set((reads ?? []).map((row) => row.announcement_id as string)),
  }
}

export function engagementForClient(settings: AnnouncementSettings, announcement: Pick<AnnouncementRow, 'engagement_mode' | 'status'>, actor: Actor): ClientEngagement {
  const engagement = resolveEngagement(settings, announcement)
  const allowed = can(actor, 'announcements.engage')
  return {
    reactions: allowed && engagement.reactions,
    reactionTypes: engagement.reactionTypes,
    comments: allowed && engagement.comments,
    replies: allowed && engagement.replies,
    editOwn: allowed && engagement.editOwn,
    deleteOwn: allowed && engagement.deleteOwn,
  }
}

/** Feed items with reactions, comment counts, read state and attachments, as the viewer may see them. */
export async function toFeedItems(
  service: Service,
  rows: AnnouncementRow[],
  context: { actor: Actor; viewer: CommentViewer; settings: AnnouncementSettings }
): Promise<FeedItem[]> {
  const ids = rows.map((row) => row.id)
  const engineerId = context.actor.kind === 'member' ? context.actor.engineerId : null
  const [engagement, attachments] = await Promise.all([loadEngagementRows(service, ids, engineerId), loadAttachments(service, ids)])
  const crossCompany = context.settings.crossCompanyVisibility

  return rows.map((row) => {
    const counts: Partial<Record<ReactionType, number>> = {}
    let total = 0
    let mine: ReactionType | null = null
    for (const reaction of engagement.reactions) {
      if (reaction.announcement_id !== row.id || !isReactionType(reaction.reaction)) continue
      if (reaction.engineer_id === engineerId) mine = reaction.reaction
      if (!canSeeReaction(reaction, context.viewer, crossCompany) && reaction.engineer_id !== engineerId) continue
      counts[reaction.reaction] = (counts[reaction.reaction] ?? 0) + 1
      total += 1
    }
    const commentCount = engagement.comments.filter(
      (comment) => comment.announcement_id === row.id && !comment.deleted_at && comment.status !== 'removed' && canSeeComment(comment, context.viewer, crossCompany)
    ).length

    return {
      id: row.id,
      title: row.title,
      body: bodyForClient(row),
      publishAt: row.publish_at ?? row.created_at,
      author: row.author_name,
      pinned: row.pinned,
      edited: Boolean(row.edited_at),
      attachments: attachments.get(row.id) ?? [],
      read: engagement.reads.has(row.id),
      engagement: engagementForClient(context.settings, row, context.actor),
      reactionCounts: counts,
      totalReactions: total,
      myReaction: mine,
      commentCount,
    }
  })
}

/**
 * One page of a tenant company's Home feed: newest first, with the pinned announcements on the first page.
 * Visibility comes from `tenant_announcement_feed()` (published, time reached, audience includes the company).
 */
export async function loadTenantFeed(
  service: Service,
  context: { actor: Actor; viewer: CommentViewer; settings: AnnouncementSettings; propertyId: string; companyId: string },
  cursor: FeedCursor | null = null,
  limit = FEED_PAGE_SIZE
): Promise<FeedPage> {
  const page = async (pinned: boolean, size: number, from: FeedCursor | null) => {
    const { data, error } = await service.rpc('tenant_announcement_feed', {
      p_property: context.propertyId,
      p_company: context.companyId,
      p_pinned: pinned,
      p_before: from?.before ?? null,
      p_before_id: from?.beforeId ?? null,
      p_limit: size,
    })
    if (error) {
      console.error('[announcements] failed to load the feed:', error.message)
      return []
    }
    return (data ?? []) as AnnouncementRow[]
  }

  const [pinnedRows, rows] = await Promise.all([cursor ? Promise.resolve([]) : page(true, 10, null), page(false, limit + 1, cursor)])
  const visible = rows.slice(0, limit)
  const last = visible[visible.length - 1]
  const [pinned, items] = await Promise.all([toFeedItems(service, pinnedRows, context), toFeedItems(service, visible, context)])
  return {
    pinned,
    items,
    nextCursor: rows.length > limit && last?.publish_at ? { before: last.publish_at, beforeId: last.id } : null,
  }
}

/** Unread announcements of the company (for the Home sidebar badge). */
export async function countUnread(service: Service, propertyId: string, companyId: string, engineerId: string) {
  const { data } = await service.rpc('tenant_announcement_feed', {
    p_property: propertyId,
    p_company: companyId,
    p_pinned: false,
    p_limit: 50,
  })
  const { data: pinned } = await service.rpc('tenant_announcement_feed', {
    p_property: propertyId,
    p_company: companyId,
    p_pinned: true,
    p_limit: 10,
  })
  const ids = [...((data ?? []) as Array<{ id: string }>), ...((pinned ?? []) as Array<{ id: string }>)].map((row) => row.id)
  if (ids.length === 0) return 0
  const { data: reads } = await service.from('announcement_reads').select('announcement_id').eq('engineer_id', engineerId).in('announcement_id', ids)
  return ids.length - (reads?.length ?? 0)
}

interface CommentRow {
  id: string
  parent_id: string | null
  author_engineer_id: string | null
  author_company_id: string | null
  author_name: string
  body: string
  status: 'visible' | 'hidden' | 'removed'
  moderation_reason: string | null
  edited_at: string | null
  deleted_at: string | null
  created_at: string
}

/** An announcement's comments as the viewer may see them, oldest first, replies after their parent. */
export async function loadComments(
  service: Service,
  announcement: Pick<AnnouncementRow, 'id' | 'property_id' | 'engagement_mode' | 'status'>,
  context: { actor: Actor; viewer: CommentViewer; settings: AnnouncementSettings }
): Promise<ClientComment[]> {
  const { data } = await service
    .from('announcement_comments')
    .select('id, parent_id, author_engineer_id, author_company_id, author_name, body, status, moderation_reason, edited_at, deleted_at, created_at')
    .eq('announcement_id', announcement.id)
    .order('created_at')
    .limit(500)
  const rows = (data ?? []) as CommentRow[]
  const engineerId = context.actor.kind === 'member' ? context.actor.engineerId : null
  const staff = context.viewer.kind === 'staff'
  const engagement = engagementForClient(context.settings, announcement, context.actor)
  const canModerate = staff && context.settings.moderationEnabled && can(context.actor, 'announcements.moderate')

  const companyIds = [...new Set(rows.map((row) => row.author_company_id).filter((id): id is string => Boolean(id)))]
  const { data: companies } = companyIds.length
    ? await service.from('tenant_companies').select('id, name').in('id', companyIds)
    : { data: [] as Array<{ id: string; name: string }> }
  const companyName = new Map((companies ?? []).map((row) => [row.id as string, row.name as string]))

  const visible = rows.filter((row) => canSeeComment(row, context.viewer, context.settings.crossCompanyVisibility))
  const hasReplies = new Set(visible.filter((row) => row.parent_id && !row.deleted_at).map((row) => row.parent_id as string))

  const comments: ClientComment[] = []
  for (const row of visible) {
    // Deleted comments disappear unless replies hang on them
    if (row.deleted_at && !hasReplies.has(row.id)) continue
    const mine = Boolean(engineerId && row.author_engineer_id === engineerId)
    const removed = row.status === 'removed'
    comments.push({
      id: row.id,
      parentId: row.parent_id,
      authorName: row.author_name,
      authorKind: row.author_company_id ? 'tenant' : 'management',
      companyName: row.author_company_id ? companyName.get(row.author_company_id) ?? null : null,
      // Tenants never see the text of a removed or deleted comment; moderators do
      body: row.deleted_at ? '' : removed && !staff ? '' : row.body,
      createdAt: row.created_at,
      edited: Boolean(row.edited_at),
      status: row.status,
      deleted: Boolean(row.deleted_at),
      mine,
      canEdit: mine && !row.deleted_at && row.status === 'visible' && engagement.editOwn,
      canDelete: mine && !row.deleted_at && engagement.deleteOwn,
      canModerate: canModerate && !row.deleted_at,
      moderationReason: staff || mine ? row.moderation_reason : null,
    })
  }

  // Top-level comments in order, each followed by its replies
  const tops = comments.filter((comment) => !comment.parentId || !comments.some((item) => item.id === comment.parentId))
  return tops.flatMap((top) => [top, ...comments.filter((comment) => comment.parentId === top.id)])
}

export { ANNOUNCEMENT_COLUMNS }
