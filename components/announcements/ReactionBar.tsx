'use client'

import { useEffect, useRef, useState } from 'react'
import { SmilePlus } from 'lucide-react'
import { REACTION_TYPES, reactionInfo, type ReactionType } from '@/lib/announcements/settings'
import { cn } from '@/lib/utils'

export interface ReactionState {
  counts: Partial<Record<ReactionType, number>>
  total: number
  mine: ReactionType | null
}

/** The reaction counts of an announcement: the most used reactions and the total. */
export function ReactionSummary({ state }: { state: ReactionState }) {
  if (state.total === 0) return null
  const top = (Object.entries(state.counts) as Array<[ReactionType, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
  return (
    <span className="inline-flex items-center gap-1 text-xs text-gray-500" title={top.map(([type, count]) => `${reactionInfo(type)?.label}: ${count}`).join(', ')}>
      <span aria-hidden="true">{top.map(([type]) => reactionInfo(type)?.emoji).join('')}</span>
      {state.total}
      <span className="sr-only">reactions</span>
    </span>
  )
}

/**
 * The member's reaction button and picker. Changes are saved right away (optimistically) through
 * PUT /api/properties/[slug]/announcements/[id]/reaction; the parent receives the new counts.
 */
export default function ReactionButton({
  slug,
  announcementId,
  types,
  state,
  onChange,
}: {
  slug: string
  announcementId: string
  types: ReactionType[]
  state: ReactionState
  onChange: (state: ReactionState) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function close(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  async function react(next: ReactionType | null) {
    if (busy) return
    setOpen(false)
    setError(null)
    const previous = state
    const counts = { ...state.counts }
    if (state.mine) counts[state.mine] = Math.max(0, (counts[state.mine] ?? 1) - 1)
    if (next) counts[next] = (counts[next] ?? 0) + 1
    const total = state.total - (state.mine ? 1 : 0) + (next ? 1 : 0)
    onChange({ counts, total, mine: next })

    setBusy(true)
    try {
      const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/announcements/${announcementId}/reaction`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-no-progress': '1' },
        body: JSON.stringify({ reaction: next }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? 'Your reaction could not be saved.')
      }
    } catch (err) {
      onChange(previous)
      setError(err instanceof Error ? err.message : 'Your reaction could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const mine = state.mine ? reactionInfo(state.mine) : null
  const available = REACTION_TYPES.filter((type) => types.includes(type.value))

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => (state.mine ? react(null) : setOpen((value) => !value))}
        onContextMenu={(event) => {
          event.preventDefault()
          setOpen(true)
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors hover:bg-gray-100',
          mine ? 'text-green-700' : 'text-gray-600'
        )}
        title={mine ? 'Remove your reaction' : 'React'}
      >
        {mine ? <span aria-hidden="true">{mine.emoji}</span> : <SmilePlus className="h-4 w-4" aria-hidden="true" />}
        {mine ? mine.label : 'React'}
      </button>
      {mine && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="ml-0.5 rounded px-1 text-xs text-gray-400 hover:text-gray-600"
          aria-label="Change reaction"
        >
          ▾
        </button>
      )}
      {open && (
        <div role="menu" className="absolute bottom-full left-0 z-20 mb-2 flex gap-1 rounded-full border border-gray-200 bg-white p-1.5 shadow-lg">
          {available.map((type) => (
            <button
              key={type.value}
              type="button"
              role="menuitem"
              onClick={() => react(type.value)}
              title={type.label}
              aria-label={type.label}
              className={cn('rounded-full px-1.5 py-1 text-xl transition-transform hover:scale-125', state.mine === type.value && 'bg-green-50')}
            >
              {type.emoji}
            </button>
          ))}
        </div>
      )}
      {error && <p className="absolute left-0 top-full mt-1 whitespace-nowrap text-xs text-red-600" role="alert">{error}</p>}
    </div>
  )
}
