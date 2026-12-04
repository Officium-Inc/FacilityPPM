'use client'

import { useEffect, useId, useState } from 'react'
import { CornerDownRight, EyeOff, MoreHorizontal, ShieldCheck } from 'lucide-react'
import BusyButton from '@/components/ui/BusyButton'
import Spinner from '@/components/ui/Spinner'
import type { ClientComment } from '@/lib/announcements/types'
import { formatPHTDateTime, cn } from '@/lib/utils'

const MAX_LENGTH = 2000

interface Props {
  slug: string
  announcementId: string
  /** Null: not loaded yet (fetched on mount). */
  initialComments?: ClientComment[] | null
  canComment: boolean
  canReply: boolean
  /** Called with the number of comments the viewer sees (to update the card's count). */
  onCountChange?: (count: number) => void
}

function countOf(comments: ClientComment[]) {
  return comments.filter((comment) => !comment.deleted && comment.status !== 'removed').length
}

/**
 * Comments of an announcement (D35): post, reply (one level), edit and delete your own as the Announcement
 * Settings allow, and moderation for staff. The server decides what each viewer sees; every change returns the
 * fresh list.
 */
export default function CommentThread({ slug, announcementId, initialComments = null, canComment, canReply, onCountChange }: Props) {
  const formId = useId()
  const base = `/api/properties/${encodeURIComponent(slug)}/announcements/${announcementId}/comments`
  const [comments, setComments] = useState<ClientComment[] | null>(initialComments)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (initialComments) return
    let cancelled = false
    fetch(base)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? 'Comments could not be loaded.')
        if (!cancelled) setComments(data.comments ?? [])
      })
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : 'Comments could not be loaded.'))
    return () => {
      cancelled = true
    }
  }, [base, initialComments])

  async function send(key: string, url: string, method: string, body?: unknown) {
    setBusy(key)
    setError(null)
    try {
      const res = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong.')
      const next = (data.comments ?? []) as ClientComment[]
      setComments(next)
      onCountChange?.(countOf(next))
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
      return false
    } finally {
      setBusy(null)
    }
  }

  async function post(event: React.FormEvent) {
    event.preventDefault()
    if (!draft.trim()) return
    if (await send('post', base, 'POST', { body: draft })) setDraft('')
  }

  async function reply(parentId: string) {
    if (!replyText.trim()) return
    if (await send(`reply-${parentId}`, base, 'POST', { body: replyText, parentId })) {
      setReplyText('')
      setReplyTo(null)
    }
  }

  if (loadError) return <p className="px-1 py-3 text-sm text-red-600">{loadError}</p>
  if (!comments) {
    return (
      <p className="flex items-center gap-2 px-1 py-3 text-sm text-gray-500" role="status">
        <Spinner className="h-3.5 w-3.5" /> Loading comments…
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}

      {comments.length === 0 ? (
        <p className="px-1 text-sm text-gray-500">{canComment ? 'No comments yet. Be the first to comment.' : 'No comments.'}</p>
      ) : (
        <ul className="space-y-3">
          {comments.map((comment) => {
            const isReply = Boolean(comment.parentId)
            const hasMenu = comment.canEdit || comment.canDelete || comment.canModerate
            return (
              <li key={comment.id} className={cn('flex gap-2', isReply && 'ml-8')}>
                {isReply && <CornerDownRight className="mt-2 h-3.5 w-3.5 shrink-0 text-gray-300" aria-hidden="true" />}
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      'rounded-xl px-3 py-2',
                      comment.authorKind === 'management' ? 'bg-green-50' : 'bg-gray-50',
                      comment.status !== 'visible' && 'border border-dashed border-amber-300 bg-amber-50/60'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs">
                        <span className="font-semibold text-gray-900">{comment.deleted ? 'Deleted comment' : comment.authorName}</span>
                        {!comment.deleted && (
                          comment.authorKind === 'management' ? (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-800">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Management
                            </span>
                          ) : (
                            comment.companyName && <span className="ml-1.5 text-gray-500">{comment.companyName}</span>
                          )
                        )}
                      </p>
                      {hasMenu && !comment.deleted && (
                        <div className="relative">
                          <button
                            type="button"
                            className="rounded p-0.5 text-gray-400 hover:bg-white hover:text-gray-600"
                            aria-label="Comment actions"
                            aria-expanded={menu === comment.id}
                            onClick={() => setMenu(menu === comment.id ? null : comment.id)}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          {menu === comment.id && (
                            <div className="absolute right-0 top-full z-20 mt-1 w-40 rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg" role="menu">
                              {comment.canEdit && (
                                <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => { setMenu(null); setEditing({ id: comment.id, text: comment.body }) }}>
                                  Edit
                                </button>
                              )}
                              {comment.canDelete && (
                                <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50" onClick={() => { setMenu(null); void send(`delete-${comment.id}`, `${base}/${comment.id}`, 'DELETE') }}>
                                  Delete
                                </button>
                              )}
                              {comment.canModerate && comment.status !== 'removed' && (
                                <>
                                  {comment.status === 'hidden' ? (
                                    <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => { setMenu(null); void send(`mod-${comment.id}`, `${base}/${comment.id}/moderate`, 'POST', { action: 'unhide' }) }}>
                                      Show again
                                    </button>
                                  ) : (
                                    <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left hover:bg-gray-50" onClick={() => {
                                      setMenu(null)
                                      const reason = window.prompt('Reason shown to the author (optional):', '') ?? null
                                      if (reason !== null) void send(`mod-${comment.id}`, `${base}/${comment.id}/moderate`, 'POST', { action: 'hide', reason })
                                    }}>
                                      Hide
                                    </button>
                                  )}
                                  <button type="button" role="menuitem" className="block w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50" onClick={() => {
                                    setMenu(null)
                                    const reason = window.prompt('Remove this comment? Reason (optional):', '')
                                    if (reason !== null) void send(`mod-${comment.id}`, `${base}/${comment.id}/moderate`, 'POST', { action: 'remove', reason })
                                  }}>
                                    Remove
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {editing?.id === comment.id ? (
                      <div className="mt-1.5 space-y-2">
                        <textarea
                          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                          rows={3}
                          maxLength={MAX_LENGTH}
                          value={editing.text}
                          onChange={(event) => setEditing({ id: comment.id, text: event.target.value })}
                          aria-label="Edit comment"
                        />
                        <div className="flex gap-2">
                          <BusyButton
                            className="rounded-lg bg-green-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-800"
                            busy={busy === `edit-${comment.id}`}
                            onClick={async () => {
                              if (await send(`edit-${comment.id}`, `${base}/${comment.id}`, 'PATCH', { body: editing.text })) setEditing(null)
                            }}
                          >
                            Save
                          </BusyButton>
                          <button type="button" className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-100" onClick={() => setEditing(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : comment.deleted ? (
                      <p className="mt-1 text-sm italic text-gray-400">This comment was deleted.</p>
                    ) : comment.status === 'removed' && !comment.body ? (
                      <p className="mt-1 text-sm italic text-gray-400">This comment was removed by the property management office.</p>
                    ) : (
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-800">{comment.body}</p>
                    )}

                    {comment.status !== 'visible' && !comment.deleted && (
                      <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-amber-800">
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                        {comment.status === 'hidden' ? 'Hidden from other tenants' : 'Removed'}
                        {comment.moderationReason ? ` — ${comment.moderationReason}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="mt-1 flex items-center gap-3 px-2 text-[11px] text-gray-400">
                    <time dateTime={comment.createdAt}>{formatPHTDateTime(comment.createdAt)}</time>
                    {comment.edited && !comment.deleted && <span>Edited</span>}
                    {canReply && !isReply && !comment.deleted && comment.status === 'visible' && (
                      <button
                        type="button"
                        className="font-medium text-gray-500 hover:text-green-700"
                        onClick={() => {
                          setReplyTo(replyTo === comment.id ? null : comment.id)
                          setReplyText('')
                        }}
                      >
                        Reply
                      </button>
                    )}
                  </div>

                  {replyTo === comment.id && (
                    <div className="mt-2 flex gap-2">
                      <textarea
                        className="min-h-[2.5rem] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                        rows={2}
                        maxLength={MAX_LENGTH}
                        value={replyText}
                        onChange={(event) => setReplyText(event.target.value)}
                        placeholder={`Reply to ${comment.authorName}…`}
                        aria-label={`Reply to ${comment.authorName}`}
                        autoFocus
                      />
                      <BusyButton
                        className="self-end rounded-lg bg-green-700 px-3 py-2 text-xs font-medium text-white hover:bg-green-800"
                        busy={busy === `reply-${comment.id}`}
                        disabled={!replyText.trim()}
                        onClick={() => reply(comment.id)}
                      >
                        Reply
                      </BusyButton>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {canComment && (
        <form id={formId} onSubmit={post} className="flex gap-2">
          <textarea
            className="min-h-[2.5rem] flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            rows={2}
            maxLength={MAX_LENGTH}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Write a comment…"
            aria-label="Write a comment"
          />
          <BusyButton
            type="submit"
            className="self-end rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800"
            busy={busy === 'post'}
            disabled={!draft.trim()}
          >
            Post
          </BusyButton>
        </form>
      )}
    </div>
  )
}
