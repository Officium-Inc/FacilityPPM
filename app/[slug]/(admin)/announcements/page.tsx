import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { displayStatus, type AnnouncementChannels, type AnnouncementStatus, type AudienceType } from '@/lib/announcements/visibility'
import AnnouncementsClient, { type AnnouncementListRow } from './AnnouncementsClient'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ tab?: string }>
}

const LIST_COLUMNS: string = 'id, title, status, publish_at, pinned, audience_type, channels, author_name, dispatched_at, created_at, updated_at'

function countBy(rows: Array<{ announcement_id: string }> | null) {
  const counts = new Map<string, number>()
  for (const row of rows ?? []) counts.set(row.announcement_id, (counts.get(row.announcement_id) ?? 0) + 1)
  return counts
}

/** Announcements of the property (announcements.view, D35): drafts, scheduled, published and archived posts. */
export default async function AnnouncementsPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { tab } = await searchParams
  const { service, property, actor } = await requirePage(slug, 'announcements.view')

  const { data } = await service
    .from('announcements')
    .select(LIST_COLUMNS)
    .eq('property_id', property.id)
    .order('created_at', { ascending: false })
    .limit(300)
  type Row = {
    id: string
    title: string
    status: AnnouncementStatus
    publish_at: string | null
    pinned: boolean
    audience_type: AudienceType
    channels: AnnouncementChannels
    author_name: string | null
    dispatched_at: string | null
    created_at: string
    updated_at: string
  }
  const rows = (data ?? []) as unknown as Row[]
  const ids = rows.map((row) => row.id)

  const [{ data: recipients }, { data: reads }, { data: reactions }, { data: comments }] = ids.length
    ? await Promise.all([
        service.from('announcement_recipients').select('announcement_id').in('announcement_id', ids),
        service.from('announcement_reads').select('announcement_id').in('announcement_id', ids),
        service.from('announcement_reactions').select('announcement_id').in('announcement_id', ids),
        service.from('announcement_comments').select('announcement_id').in('announcement_id', ids).is('deleted_at', null),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }]
  const recipientCount = countBy(recipients as Array<{ announcement_id: string }> | null)
  const readCount = countBy(reads as Array<{ announcement_id: string }> | null)
  const reactionCount = countBy(reactions as Array<{ announcement_id: string }> | null)
  const commentCount = countBy(comments as Array<{ announcement_id: string }> | null)

  const list: AnnouncementListRow[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: displayStatus(row),
    publishAt: row.publish_at,
    updatedAt: row.updated_at,
    pinned: row.pinned,
    audience: row.audience_type,
    channels: row.channels,
    author: row.author_name,
    recipients: recipientCount.get(row.id) ?? 0,
    reads: readCount.get(row.id) ?? 0,
    reactions: reactionCount.get(row.id) ?? 0,
    comments: commentCount.get(row.id) ?? 0,
  }))

  return (
    <AnnouncementsClient
      slug={slug}
      rows={list}
      canManage={can(actor, 'announcements.manage')}
      initialTab={tab === 'draft' || tab === 'scheduled' || tab === 'published' || tab === 'archived' ? tab : 'all'}
    />
  )
}
