'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Archive, ArchiveRestore, Pencil, Pin, PinOff, Undo2 } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import type { AnnouncementDisplayStatus } from '@/lib/announcements/visibility'

const BUTTON = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50'

/** Manager actions on an announcement: edit, pin, archive, back to draft (announcements.manage). */
export default function AnnouncementActions({
  slug,
  id,
  status,
  pinned,
  canUnschedule,
}: {
  slug: string
  id: string
  status: AnnouncementDisplayStatus
  pinned: boolean
  canUnschedule: boolean
}) {
  const router = useProgressRouter()
  const base = `/api/properties/${encodeURIComponent(slug)}/announcements/${id}`
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmArchive, setConfirmArchive] = useState(false)

  async function call(key: string, path: string, body?: unknown) {
    setBusy(key)
    setError(null)
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong.')
      router.refresh()
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
      return false
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2 lg:items-end">
      <div className="flex flex-wrap gap-2">
        {status !== 'archived' && (
          <Link href={`/${slug}/announcements/${id}/edit`} className={BUTTON}>
            <Pencil className="h-4 w-4" /> Edit
          </Link>
        )}
        {(status === 'published' || status === 'scheduled') && (
          <BusyButton className={BUTTON} busy={busy === 'pin'} onClick={() => call('pin', `${base}/pin`, { pinned: !pinned })}>
            {pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />} {pinned ? 'Unpin' : 'Pin to top'}
          </BusyButton>
        )}
        {canUnschedule && (
          <BusyButton className={BUTTON} busy={busy === 'unschedule'} onClick={() => call('unschedule', `${base}/unschedule`)}>
            <Undo2 className="h-4 w-4" /> Back to draft
          </BusyButton>
        )}
        {status === 'published' && (
          <button type="button" className={BUTTON} onClick={() => setConfirmArchive(true)}>
            <Archive className="h-4 w-4" /> Archive
          </button>
        )}
        {status === 'archived' && (
          <BusyButton className={BUTTON} busy={busy === 'unarchive'} onClick={() => call('unarchive', `${base}/archive`, { archived: false })}>
            <ArchiveRestore className="h-4 w-4" /> Restore
          </BusyButton>
        )}
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <ConfirmDialog
        open={confirmArchive}
        title="Archive announcement"
        message="Archive this announcement? It leaves the tenants' Home feed; you can restore it later."
        confirmLabel="Archive"
        busy={busy === 'archive'}
        onConfirm={async () => {
          await call('archive', `${base}/archive`, { archived: true })
          setConfirmArchive(false)
        }}
        onCancel={() => setConfirmArchive(false)}
      />
    </div>
  )
}
