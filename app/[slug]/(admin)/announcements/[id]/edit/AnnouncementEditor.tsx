'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { ArrowLeft, CalendarClock, Eye, Paperclip, Send, Trash2, X } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import AttachmentList from '@/components/announcements/AttachmentList'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { Skeleton } from '@/components/ui/Skeleton'
import UploadProgress from '@/components/ui/UploadProgress'
import { ATTACHMENT_MAX_BYTES } from '@/lib/announcements/input'
import { ENGAGEMENT_MODES, type EngagementMode } from '@/lib/announcements/settings'
import type { ClientAttachment } from '@/lib/announcements/types'
import {
  AUDIENCE_LABELS,
  CHANNEL_LABELS,
  STATUS_LABELS,
  STATUS_STYLES,
  type AnnouncementChannels,
  type AnnouncementDisplayStatus,
  type AudienceType,
} from '@/lib/announcements/visibility'
import { uploadWithProgress } from '@/lib/progress/upload'
import type { RichTextDoc } from '@/lib/rich-text/schema'
import { isoToPhtInput, phtInputToIso } from '@/lib/time'
import { cn, formatPHTDateTime } from '@/lib/utils'

const RichTextEditor = dynamic(() => import('@/components/rich-text/RichTextEditor'), {
  ssr: false,
  loading: () => <Skeleton className="h-72 w-full rounded-lg" />,
})

interface Option {
  id: string
  label: string
}

interface EditorAnnouncement {
  id: string
  title: string
  body: RichTextDoc
  status: AnnouncementDisplayStatus
  publishAt: string | null
  audienceType: AudienceType
  companyIds: string[]
  floorIds: string[]
  channels: AnnouncementChannels
  engagementMode: EngagementMode | null
  /** Notifications/emails went out: audience and channels are fixed. */
  dispatched: boolean
}

interface Props {
  slug: string
  announcement: EditorAnnouncement
  attachments: ClientAttachment[]
  companies: Option[]
  floors: Option[]
  defaultModeLabel: string
}

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 disabled:bg-gray-50'
const PRIMARY = 'rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800'
const SECONDARY = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50'

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <h3 className="mb-3 text-sm font-semibold text-gray-900">{title}</h3>
      {children}
    </section>
  )
}

function Picker({ options, selected, onChange, disabled, empty }: { options: Option[]; selected: string[]; onChange: (ids: string[]) => void; disabled?: boolean; empty: string }) {
  const [query, setQuery] = useState('')
  const visible = options.filter((option) => option.label.toLowerCase().includes(query.trim().toLowerCase()))
  if (options.length === 0) return <p className="text-xs text-gray-500">{empty}</p>
  return (
    <div className="mt-2 space-y-2">
      {options.length > 6 && (
        <input className={INPUT} placeholder="Search…" value={query} onChange={(event) => setQuery(event.target.value)} disabled={disabled} aria-label="Search" />
      )}
      <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-gray-100 p-2">
        {visible.map((option) => (
          <li key={option.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-sm text-gray-700 hover:bg-gray-50">
              <input
                type="checkbox"
                className="rounded border-gray-300 text-green-600 focus:ring-green-500"
                checked={selected.includes(option.id)}
                disabled={disabled}
                onChange={(event) => onChange(event.target.checked ? [...selected, option.id] : selected.filter((id) => id !== option.id))}
              />
              {option.label}
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-500">{selected.length} selected</p>
    </div>
  )
}

/**
 * The announcement editor (D35): title, rich text with images, attachments, audience, channels, engagement and
 * publishing (now or scheduled, in Philippine time). Drafts save explicitly; publishing saves first.
 */
export default function AnnouncementEditor({ slug, announcement, attachments: initialAttachments, companies, floors, defaultModeLabel }: Props) {
  const router = useProgressRouter()
  const base = `/api/properties/${encodeURIComponent(slug)}/announcements/${announcement.id}`
  const draft = announcement.status === 'draft'
  const scheduled = announcement.status === 'scheduled'
  const deliveryLocked = announcement.dispatched

  const [title, setTitle] = useState(announcement.title === 'Untitled announcement' && draft ? '' : announcement.title)
  const [body, setBody] = useState<RichTextDoc>(announcement.body)
  const [audienceType, setAudienceType] = useState<AudienceType>(announcement.audienceType)
  const [companyIds, setCompanyIds] = useState(announcement.companyIds)
  const [floorIds, setFloorIds] = useState(announcement.floorIds)
  const [channels, setChannels] = useState<AnnouncementChannels>(announcement.channels)
  const [engagementMode, setEngagementMode] = useState<EngagementMode | ''>(announcement.engagementMode ?? '')
  const [attachments, setAttachments] = useState(initialAttachments)
  const [uploads, setUploads] = useState<Array<{ key: string; name: string; fraction: number }>>([])
  const [when, setWhen] = useState<'now' | 'schedule'>('now')
  const [scheduleAt, setScheduleAt] = useState(() => isoToPhtInput(new Date(Date.now() + 60 * 60 * 1000).toISOString()))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const minSchedule = useMemo(() => isoToPhtInput(new Date().toISOString()), [])

  function changed<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setDirty(true)
    }
  }

  async function request(key: string, path: string, method: string, payload?: unknown) {
    setBusy(key)
    setMessage(null)
    try {
      const res = await fetch(path, {
        method,
        headers: payload === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong.')
      return data as Record<string, unknown>
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Something went wrong.' })
      return null
    } finally {
      setBusy(null)
    }
  }

  function payload() {
    return {
      title: title.trim() || 'Untitled announcement',
      body,
      engagementMode: engagementMode || null,
      ...(deliveryLocked ? {} : { audienceType, companyIds, floorIds, channels }),
    }
  }

  async function save(key = 'save') {
    const result = await request(key, base, 'PATCH', payload())
    if (result) {
      setDirty(false)
      if (key === 'save') setMessage({ type: 'success', text: draft ? 'Draft saved.' : 'Changes saved.' })
    }
    return Boolean(result)
  }

  async function publish() {
    if (!title.trim()) return setMessage({ type: 'error', text: 'Add a title before publishing.' })
    let publishAt: string | null = null
    if (when === 'schedule') {
      publishAt = phtInputToIso(scheduleAt)
      if (!publishAt) return setMessage({ type: 'error', text: 'Choose a valid date and time.' })
    }
    if (!(await save('publish'))) return
    const result = await request('publish', `${base}/publish`, 'POST', { publishAt })
    if (result) router.push(`/${slug}/announcements/${announcement.id}`)
  }

  async function uploadFiles(files: File[], kind: 'image' | 'attachment'): Promise<ClientAttachment[]> {
    const done: ClientAttachment[] = []
    for (const file of files) {
      if (file.size > ATTACHMENT_MAX_BYTES) {
        setMessage({ type: 'error', text: `${file.name} is larger than 20 MB.` })
        continue
      }
      const key = `${Date.now()}-${file.name}`
      setUploads((current) => [...current, { key, name: file.name, fraction: 0 }])
      const form = new FormData()
      form.append('file', file)
      form.append('kind', kind)
      try {
        const res = await uploadWithProgress<{ attachment?: ClientAttachment; error?: string }>(`${base}/attachments`, form, {
          onProgress: (fraction) => setUploads((current) => current.map((item) => (item.key === key ? { ...item, fraction } : item))),
        })
        if (res.ok && res.data?.attachment) done.push(res.data.attachment)
        else setMessage({ type: 'error', text: res.data?.error ?? `${file.name} could not be uploaded.` })
      } catch {
        setMessage({ type: 'error', text: `${file.name} could not be uploaded.` })
      } finally {
        setUploads((current) => current.filter((item) => item.key !== key))
      }
    }
    return done
  }

  async function removeAttachment(attachment: ClientAttachment) {
    const result = await request(`remove-${attachment.id}`, `${base}/attachments/${attachment.id}`, 'DELETE')
    if (result) setAttachments((current) => current.filter((item) => item.id !== attachment.id))
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/announcements`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Announcements
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-gray-900">{draft ? 'Write announcement' : 'Edit announcement'}</h2>
            <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', STATUS_STYLES[announcement.status])}>{STATUS_LABELS[announcement.status]}</span>
            {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {!draft && (
              <Link href={`/${slug}/announcements/${announcement.id}`} className={SECONDARY}>
                <Eye className="h-4 w-4" /> View
              </Link>
            )}
            <BusyButton className={SECONDARY} busy={busy === 'save'} busyLabel="Saving…" onClick={() => void save()} disabled={busy !== null}>
              {draft ? 'Save draft' : 'Save changes'}
            </BusyButton>
          </div>
        </div>
      </div>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          <div>
            <label htmlFor="announcement-title" className="mb-1 block text-xs font-medium text-gray-700">Title</label>
            <input
              id="announcement-title"
              className={cn(INPUT, 'text-base font-semibold')}
              value={title}
              maxLength={200}
              placeholder="e.g. Water interruption on Saturday"
              onChange={(event) => changed(setTitle)(event.target.value)}
            />
          </div>
          <div>
            <p id="announcement-body-label" className="mb-1 block text-xs font-medium text-gray-700">Announcement</p>
            <RichTextEditor
              value={body}
              onChange={changed(setBody)}
              labelledBy="announcement-body-label"
              onUploadImage={async (file) => {
                const [image] = await uploadFiles([file], 'image')
                if (image) setDirty(true)
                return image?.url ?? null
              }}
            />
          </div>
          <div className="rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-900">Attachments</h3>
              <label className={cn(SECONDARY, 'cursor-pointer')}>
                <Paperclip className="h-4 w-4" /> Attach files
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,image/*"
                  onChange={async (event) => {
                    const files = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    const added = await uploadFiles(files, 'attachment')
                    if (added.length) setAttachments((current) => [...current, ...added])
                  }}
                />
              </label>
            </div>
            <p className="mt-1 text-xs text-gray-500">PDF, Word, Excel or images, up to 20 MB each. Tenants download them from the post.</p>
            <div className="mt-3 space-y-2">
              {uploads.map((upload) => (
                <UploadProgress key={upload.key} label={`Uploading ${upload.name}`} fraction={upload.fraction} className="max-w-sm" />
              ))}
              {attachments.length === 0 && uploads.length === 0 ? (
                <p className="text-sm text-gray-400">No attachments.</p>
              ) : (
                <AttachmentList
                  attachments={attachments}
                  actions={(attachment) => (
                    <button
                      type="button"
                      className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                      aria-label={`Remove ${attachment.name}`}
                      disabled={busy === `remove-${attachment.id}`}
                      onClick={() => void removeAttachment(attachment)}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                />
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <Panel title="Audience">
            {deliveryLocked && <p className="mb-2 text-xs text-gray-500">This announcement has been sent; its audience can no longer change.</p>}
            <div className="space-y-1.5" role="radiogroup" aria-label="Audience">
              {(['all', 'companies', 'floors'] as AudienceType[]).map((type) => (
                <label key={type} className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="radio" name="audience" className="text-green-600 focus:ring-green-500" checked={audienceType === type} disabled={deliveryLocked} onChange={() => changed(setAudienceType)(type)} />
                  {AUDIENCE_LABELS[type]}
                </label>
              ))}
            </div>
            {audienceType === 'companies' && (
              <Picker options={companies} selected={companyIds} onChange={changed(setCompanyIds)} disabled={deliveryLocked} empty="No active tenant companies yet." />
            )}
            {audienceType === 'floors' && (
              <>
                <Picker options={floors} selected={floorIds} onChange={changed(setFloorIds)} disabled={deliveryLocked} empty="No floors yet." />
                <p className="mt-1 text-xs text-gray-500">Goes to the companies occupying these floors when it is published.</p>
              </>
            )}
          </Panel>

          <Panel title="Send via">
            <div className="space-y-1.5" role="radiogroup" aria-label="Channels">
              {(['portal', 'email', 'both'] as AnnouncementChannels[]).map((value) => (
                <label key={value} className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="radio" name="channels" className="text-green-600 focus:ring-green-500" checked={channels === value} disabled={deliveryLocked} onChange={() => changed(setChannels)(value)} />
                  {CHANNEL_LABELS[value]}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-gray-500">Every announcement appears on the tenants&apos; Home page; the Tenant Portal channel also notifies them in the app, email sends the post to their inbox.</p>
          </Panel>

          <Panel title="Engagement">
            <select
              className={INPUT}
              value={engagementMode}
              onChange={(event) => changed(setEngagementMode)(event.target.value as EngagementMode | '')}
              aria-label="Engagement"
            >
              <option value="">Property default ({defaultModeLabel})</option>
              {ENGAGEMENT_MODES.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-gray-500">
              The defaults and what each mode allows are set in{' '}
              <Link href={`/${slug}/settings/announcements`} className="font-medium text-green-700 hover:underline">
                Announcement Settings
              </Link>
              .
            </p>
          </Panel>

          {draft ? (
            <Panel title="Publish">
              <div className="space-y-1.5" role="radiogroup" aria-label="When">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="radio" name="when" className="text-green-600 focus:ring-green-500" checked={when === 'now'} onChange={() => setWhen('now')} />
                  Publish now
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="radio" name="when" className="text-green-600 focus:ring-green-500" checked={when === 'schedule'} onChange={() => setWhen('schedule')} />
                  Schedule
                </label>
              </div>
              {when === 'schedule' && (
                <div className="mt-2">
                  <input
                    type="datetime-local"
                    className={INPUT}
                    value={scheduleAt}
                    min={minSchedule}
                    onChange={(event) => setScheduleAt(event.target.value)}
                    aria-label="Publish date and time (Philippine time)"
                  />
                  <p className="mt-1 text-xs text-gray-500">Philippine time.</p>
                </div>
              )}
              <BusyButton
                className={cn(PRIMARY, 'mt-4 w-full')}
                busy={busy === 'publish'}
                busyLabel={when === 'now' ? 'Publishing…' : 'Scheduling…'}
                disabled={busy !== null || uploads.length > 0}
                onClick={() => void publish()}
              >
                {when === 'now' ? <Send className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
                {when === 'now' ? 'Publish' : 'Schedule'}
              </BusyButton>
              <button
                type="button"
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 text-sm text-red-600 hover:text-red-700"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-4 w-4" /> Delete draft
              </button>
            </Panel>
          ) : (
            <Panel title="Publishing">
              <p className="text-sm text-gray-700">
                {scheduled ? 'Goes out' : 'Published'} {announcement.publishAt ? formatPHTDateTime(announcement.publishAt) : ''}
              </p>
              {scheduled && !announcement.dispatched && (
                <BusyButton
                  className={cn(SECONDARY, 'mt-3 w-full')}
                  busy={busy === 'unschedule'}
                  onClick={async () => {
                    if (await request('unschedule', `${base}/unschedule`, 'POST')) router.refresh()
                  }}
                >
                  Back to draft
                </BusyButton>
              )}
            </Panel>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete draft"
        message="Delete this draft and its files? This cannot be undone."
        confirmLabel="Delete"
        danger
        busy={busy === 'delete'}
        onConfirm={async () => {
          const result = await request('delete', base, 'DELETE')
          setConfirmDelete(false)
          if (result) router.push(`/${slug}/announcements`)
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}
