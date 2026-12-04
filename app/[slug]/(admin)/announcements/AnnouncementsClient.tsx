'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Megaphone, MessageSquare, Pin, Plus, Settings, SmilePlus } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import BusyButton from '@/components/ui/BusyButton'
import {
  AUDIENCE_LABELS,
  CHANNEL_LABELS,
  STATUS_LABELS,
  STATUS_STYLES,
  type AnnouncementChannels,
  type AnnouncementDisplayStatus,
  type AudienceType,
} from '@/lib/announcements/visibility'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface AnnouncementListRow {
  id: string
  title: string
  status: AnnouncementDisplayStatus
  publishAt: string | null
  updatedAt: string
  pinned: boolean
  audience: AudienceType
  channels: AnnouncementChannels
  author: string | null
  recipients: number
  reads: number
  reactions: number
  comments: number
}

type Tab = 'all' | AnnouncementDisplayStatus

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'published', label: 'Published' },
  { key: 'archived', label: 'Archived' },
]

export default function AnnouncementsClient({ slug, rows, canManage, initialTab }: { slug: string; rows: AnnouncementListRow[]; canManage: boolean; initialTab: Tab }) {
  const router = useProgressRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const visible = tab === 'all' ? rows : rows.filter((row) => row.status === tab)
  const count = (key: Tab) => (key === 'all' ? rows.length : rows.filter((row) => row.status === key).length)

  function selectTab(key: Tab) {
    setTab(key)
    window.history.replaceState(null, '', key === 'all' ? window.location.pathname : `${window.location.pathname}?tab=${key}`)
  }

  async function create() {
    setCreating(true)
    setError(null)
    const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/announcements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Untitled announcement' }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setCreating(false)
      setError(data.error ?? 'The announcement could not be created.')
      return
    }
    router.push(`/${slug}/announcements/${data.announcement.id}/edit`)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Announcements</h2>
          <p className="mt-0.5 text-sm text-gray-500">News and notices for the tenants, on their Home page and by email.</p>
        </div>
        <div className="flex items-center gap-2">
          {canManage && (
            <Link
              href={`/${slug}/settings/announcements`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-600 hover:bg-gray-50"
              title="Announcement Settings"
              aria-label="Announcement Settings"
            >
              <Settings className="h-4 w-4" />
            </Link>
          )}
          {canManage && (
            <BusyButton className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800" busy={creating} busyLabel="Creating…" onClick={create}>
              <Plus className="h-4 w-4" /> New announcement
            </BusyButton>
          )}
        </div>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}

      <div className="flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => selectTab(key)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === key ? 'border-green-600 text-green-700' : 'border-transparent text-gray-500 hover:text-gray-700'
            )}
          >
            {label} <span className="ml-1 rounded-full bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">{count(key)}</span>
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <Megaphone className="h-8 w-8 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-medium text-gray-700">{rows.length === 0 ? 'No announcements yet' : 'Nothing here'}</p>
            {rows.length === 0 && canManage && <p className="text-xs text-gray-500">Write the first one with “New announcement”.</p>}
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {visible.map((row) => {
              const href = row.status === 'draft' && canManage ? `/${slug}/announcements/${row.id}/edit` : `/${slug}/announcements/${row.id}`
              const readRate = row.recipients ? Math.round((row.reads / row.recipients) * 100) : null
              return (
                <li key={row.id}>
                  <Link href={href} className="flex flex-col gap-2 px-5 py-4 transition-colors hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', STATUS_STYLES[row.status])}>{STATUS_LABELS[row.status]}</span>
                        {row.pinned && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                            <Pin className="h-3 w-3" aria-hidden="true" /> Pinned
                          </span>
                        )}
                        <p className="truncate text-sm font-semibold text-gray-900">{row.title}</p>
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        {AUDIENCE_LABELS[row.audience]} · {CHANNEL_LABELS[row.channels]}
                        {row.status === 'draft'
                          ? ` · edited ${formatPHTDateTime(row.updatedAt)}`
                          : row.publishAt
                            ? ` · ${row.status === 'scheduled' ? 'goes out' : 'published'} ${formatPHTDateTime(row.publishAt)}`
                            : ''}
                        {row.author ? ` · ${row.author}` : ''}
                      </p>
                    </div>
                    {row.status !== 'draft' && row.status !== 'scheduled' && (
                      <div className="flex shrink-0 items-center gap-4 text-xs text-gray-500">
                        <span title="Read by / audience">
                          <span className="font-semibold text-gray-900">{row.reads}</span>/{row.recipients} read{readRate !== null ? ` (${readRate}%)` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1" title="Reactions">
                          <SmilePlus className="h-3.5 w-3.5" aria-hidden="true" /> {row.reactions}
                        </span>
                        <span className="inline-flex items-center gap-1" title="Comments">
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> {row.comments}
                        </span>
                      </div>
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
