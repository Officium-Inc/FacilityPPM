/** Announcement data as client components receive it (D35). Types only; client-safe. */
import type { RichTextDoc } from '@/lib/rich-text/schema'
import type { ReactionType } from './settings'

export interface ClientAttachment {
  id: string
  kind: 'image' | 'attachment'
  name: string
  url: string
  mimeType: string
  size: number
}

export interface ClientEngagement {
  reactions: boolean
  reactionTypes: ReactionType[]
  comments: boolean
  replies: boolean
  editOwn: boolean
  deleteOwn: boolean
}

export interface FeedItem {
  id: string
  title: string
  body: RichTextDoc
  publishAt: string
  author: string | null
  pinned: boolean
  edited: boolean
  attachments: ClientAttachment[]
  read: boolean
  engagement: ClientEngagement
  reactionCounts: Partial<Record<ReactionType, number>>
  totalReactions: number
  myReaction: ReactionType | null
  commentCount: number
}

export interface FeedCursor {
  before: string
  beforeId: string
}

export interface FeedPage {
  /** Pinned announcements (first page only). */
  pinned: FeedItem[]
  items: FeedItem[]
  nextCursor: FeedCursor | null
}

export interface ClientComment {
  id: string
  parentId: string | null
  authorName: string
  /** Management replies have no company. */
  authorKind: 'management' | 'tenant'
  companyName: string | null
  body: string
  createdAt: string
  edited: boolean
  status: 'visible' | 'hidden' | 'removed'
  deleted: boolean
  mine: boolean
  canEdit: boolean
  canDelete: boolean
  canModerate: boolean
  moderationReason: string | null
}
