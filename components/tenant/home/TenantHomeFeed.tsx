'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Megaphone } from 'lucide-react'
import AnnouncementCard from '@/components/announcements/AnnouncementCard'
import { Skeleton, SkeletonText } from '@/components/ui/Skeleton'
import BusyButton from '@/components/ui/BusyButton'
import type { FeedCursor, FeedItem, FeedPage } from '@/lib/announcements/types'

const READ_FLUSH_MS = 2000

function FeedCardSkeleton() {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5" aria-hidden="true">
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
      <Skeleton className="mt-4 h-4 w-2/3" />
      <SkeletonText lines={3} className="mt-3" />
    </div>
  )
}

/**
 * The announcement wall of the Tenant Portal Home (D35): pinned posts first, then the newest. More posts load
 * when the end of the list comes into view (or with the button). Reads are sent in small batches.
 */
export default function TenantHomeFeed({ slug, propertyName, initial }: { slug: string; propertyName: string; initial: FeedPage }) {
  const [pinned] = useState<FeedItem[]>(initial.pinned)
  const [items, setItems] = useState<FeedItem[]>(initial.items)
  const [cursor, setCursor] = useState<FeedCursor | null>(initial.nextCursor)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const pendingReads = useRef(new Set<string>())
  const flushTimer = useRef<number | undefined>(undefined)

  const flushReads = useCallback(() => {
    const ids = [...pendingReads.current]
    pendingReads.current.clear()
    if (ids.length === 0) return
    void fetch(`/api/properties/${encodeURIComponent(slug)}/announcements/reads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-no-progress': '1' },
      body: JSON.stringify({ ids }),
      keepalive: true,
    }).catch(() => undefined)
  }, [slug])

  const onSeen = useCallback(
    (id: string) => {
      pendingReads.current.add(id)
      window.clearTimeout(flushTimer.current)
      flushTimer.current = window.setTimeout(flushReads, READ_FLUSH_MS)
    },
    [flushReads]
  )

  // Send what is pending when the tenant leaves the page
  useEffect(() => {
    const flush = () => flushReads()
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.clearTimeout(flushTimer.current)
      flushReads()
    }
  }, [flushReads])

  const loadMore = useCallback(async () => {
    if (!cursor || loading) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ before: cursor.before, beforeId: cursor.beforeId })
      const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/announcements/feed?${params}`)
      const data = (await res.json().catch(() => ({}))) as Partial<FeedPage> & { error?: string }
      if (!res.ok) throw new Error(data.error ?? 'More announcements could not be loaded.')
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id))
        return [...current, ...(data.items ?? []).filter((item) => !seen.has(item.id))]
      })
      setCursor(data.nextCursor ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'More announcements could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [cursor, loading, slug])

  // Infinite scroll
  useEffect(() => {
    const element = sentinel.current
    if (!element || !cursor) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && void loadMore(), { rootMargin: '400px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [cursor, loadMore])

  if (pinned.length === 0 && items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white px-6 py-14 text-center">
        <Megaphone className="h-8 w-8 text-gray-300" aria-hidden="true" />
        <p className="text-sm font-medium text-gray-700">No announcements yet</p>
        <p className="max-w-sm text-xs text-gray-500">News and notices from {propertyName} will appear here.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4" aria-live="polite">
      {[...pinned, ...items].map((item) => (
        <AnnouncementCard key={item.id} slug={slug} item={item} propertyName={propertyName} onSeen={onSeen} />
      ))}

      {loading && <FeedCardSkeleton />}
      {error && <p className="text-center text-sm text-red-600" role="alert">{error}</p>}
      {cursor ? (
        <div ref={sentinel} className="flex justify-center py-2">
          <BusyButton
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            busy={loading}
            busyLabel="Loading…"
            onClick={() => void loadMore()}
          >
            Load more
          </BusyButton>
        </div>
      ) : (
        items.length > 3 && <p className="py-2 text-center text-xs text-gray-400">You&apos;re all caught up.</p>
      )}
    </div>
  )
}
