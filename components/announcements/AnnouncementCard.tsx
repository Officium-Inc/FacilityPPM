'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { MessageSquare, Pin } from 'lucide-react'
import RichTextView from '@/components/rich-text/RichTextView'
import AttachmentList from './AttachmentList'
import CommentThread from './CommentThread'
import ReactionButton, { ReactionSummary, type ReactionState } from './ReactionBar'
import type { ClientComment, FeedItem } from '@/lib/announcements/types'
import { cn, formatPHTDateTime } from '@/lib/utils'

/** Time a card must stay mostly on screen before it counts as read. */
const READ_AFTER_MS = 1500

interface Props {
  slug: string
  item: FeedItem
  propertyName: string
  /** Called once when the tenant has seen the post (on screen for a moment, or expanded). */
  onSeen?: (id: string) => void
  /** Show the comments open (the single-post page). */
  commentsOpen?: boolean
  initialComments?: ClientComment[] | null
  /** Link the title to the post's own page. */
  linkTitle?: boolean
}

/**
 * One announcement in the Tenant Portal Home feed (D35): author and date, the text (long posts fold with
 * "See more"), attachments, reactions and comments as the Announcement Settings allow.
 */
export default function AnnouncementCard({ slug, item, propertyName, onSeen, commentsOpen = false, initialComments = null, linkTitle = true }: Props) {
  const cardRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const [showComments, setShowComments] = useState(commentsOpen)
  const [commentCount, setCommentCount] = useState(item.commentCount)
  const [reactions, setReactions] = useState<ReactionState>({ counts: item.reactionCounts, total: item.totalReactions, mine: item.myReaction })
  const [read, setRead] = useState(item.read)
  const seenRef = useRef(item.read)

  function markSeen() {
    if (seenRef.current) return
    seenRef.current = true
    setRead(true)
    onSeen?.(item.id)
  }

  // "See more" only when the text is taller than the folded height
  useLayoutEffect(() => {
    const element = bodyRef.current
    if (!element) return
    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 4)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Read when at least half of the card stays visible for a moment
  useEffect(() => {
    const element = cardRef.current
    if (!element || seenRef.current || !onSeen) return
    let timer: number | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) timer = window.setTimeout(markSeen, READ_AFTER_MS)
        else window.clearTimeout(timer)
      },
      { threshold: 0.5 }
    )
    observer.observe(element)
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSeen])

  const href = `/${slug}/tenant/announcements/${item.id}`
  const engagement = item.engagement

  return (
    <article ref={cardRef} className="rounded-xl border border-gray-200 bg-white" aria-labelledby={`announcement-${item.id}`}>
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-green-600 text-sm font-bold text-white" aria-hidden="true">
            {propertyName.charAt(0).toUpperCase() || 'T'}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-gray-900">{propertyName}</p>
            <p className="truncate text-xs text-gray-500">
              {item.author ? `${item.author} · ` : ''}
              <time dateTime={item.publishAt}>{formatPHTDateTime(item.publishAt)}</time>
              {item.edited && ' · Edited'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {item.pinned && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
              <Pin className="h-3 w-3" aria-hidden="true" /> Pinned
            </span>
          )}
          {!read && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-green-700">
              <span className="h-2 w-2 rounded-full bg-green-600" aria-hidden="true" /> New
            </span>
          )}
        </div>
      </header>

      <div className="px-5 pt-3">
        <h3 id={`announcement-${item.id}`} className="text-base font-semibold text-gray-900">
          {linkTitle ? (
            <Link href={href} className="hover:text-green-700 hover:underline">
              {item.title}
            </Link>
          ) : (
            item.title
          )}
        </h3>
        <div ref={bodyRef} className={cn('relative mt-2', !expanded && 'max-h-72 overflow-hidden')}>
          <RichTextView doc={item.body} />
          {!expanded && overflowing && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white to-transparent" aria-hidden="true" />
          )}
        </div>
        {!expanded && overflowing && (
          <button
            type="button"
            className="mt-1 text-sm font-medium text-gray-500 hover:text-green-700"
            onClick={() => {
              setExpanded(true)
              markSeen()
            }}
          >
            …See more
          </button>
        )}
        {item.attachments.some((attachment) => attachment.kind === 'attachment') && (
          <div className="mt-3">
            <AttachmentList attachments={item.attachments} />
          </div>
        )}
      </div>

      {(reactions.total > 0 || commentCount > 0) && (
        <div className="mx-5 mt-3 flex items-center justify-between border-b border-gray-100 pb-2">
          <ReactionSummary state={reactions} />
          {commentCount > 0 && (
            <button type="button" className="text-xs text-gray-500 hover:text-green-700 hover:underline" onClick={() => setShowComments((value) => !value)}>
              {commentCount} comment{commentCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
      )}

      {(engagement.reactions || engagement.comments) && (
        <div className="flex items-center gap-1 px-3 py-1.5">
          {engagement.reactions && (
            <ReactionButton slug={slug} announcementId={item.id} types={engagement.reactionTypes} state={reactions} onChange={setReactions} />
          )}
          {engagement.comments && (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100"
              onClick={() => setShowComments((value) => !value)}
              aria-expanded={showComments}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" /> Comment
            </button>
          )}
        </div>
      )}

      {showComments && (
        <div className="border-t border-gray-100 px-5 py-4">
          <CommentThread
            slug={slug}
            announcementId={item.id}
            initialComments={initialComments}
            canComment={engagement.comments}
            canReply={engagement.replies}
            onCountChange={setCommentCount}
          />
        </div>
      )}
      {!engagement.reactions && !engagement.comments && <div className="h-4" />}
    </article>
  )
}
