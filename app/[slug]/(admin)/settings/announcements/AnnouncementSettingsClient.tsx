'use client'

import { useState } from 'react'
import BusyButton from '@/components/ui/BusyButton'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import { ENGAGEMENT_MODES, REACTION_TYPES, type AnnouncementSettings, type ReactionType } from '@/lib/announcements/settings'
import { cn } from '@/lib/utils'

type BooleanKey = {
  [K in keyof AnnouncementSettings]: AnnouncementSettings[K] extends boolean ? K : never
}[keyof AnnouncementSettings]

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <div className="border-b border-gray-100 px-5 py-4">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        {description && <p className="mt-0.5 text-xs text-gray-500">{description}</p>}
      </div>
      <div className="space-y-4 px-5 py-4">{children}</div>
    </section>
  )
}

function Toggle({ label, description, checked, disabled, onChange }: { label: string; description?: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className={cn('flex items-start justify-between gap-4', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}>
      <span>
        <span className="block text-sm font-medium text-gray-800">{label}</span>
        {description && <span className="block text-xs text-gray-500">{description}</span>}
      </span>
      <span className="relative mt-0.5 inline-flex shrink-0">
        <input type="checkbox" className="peer sr-only" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
        <span className="h-5 w-9 rounded-full bg-gray-300 transition-colors peer-checked:bg-green-600 peer-focus-visible:ring-2 peer-focus-visible:ring-green-500 peer-focus-visible:ring-offset-2" />
        <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  )
}

/** The Announcement Settings form (announcements.manage to change; read-only otherwise). */
export default function AnnouncementSettingsClient({ slug, initial, canEdit }: { slug: string; initial: AnnouncementSettings; canEdit: boolean }) {
  const router = useProgressRouter()
  const [settings, setSettings] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const disabled = !canEdit || busy

  function set<K extends keyof AnnouncementSettings>(key: K, value: AnnouncementSettings[K]) {
    setSettings((current) => ({ ...current, [key]: value }))
    setMessage(null)
  }
  const toggle = (key: BooleanKey) => (value: boolean) => set(key, value)

  function toggleReaction(type: ReactionType, on: boolean) {
    const next = on ? [...settings.reactionTypes, type] : settings.reactionTypes.filter((item) => item !== type)
    set('reactionTypes', REACTION_TYPES.map((item) => item.value).filter((value) => next.includes(value)))
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/announcement-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'The settings could not be saved.')
      setMessage({ type: 'success', text: 'Announcement settings saved.' })
      router.refresh()
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The settings could not be saved.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      {!canEdit && <p className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-500">View only: your role cannot change these settings.</p>}

      <Section title="Default engagement" description="Used by every announcement that does not choose its own.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Default engagement">
          {ENGAGEMENT_MODES.map((mode) => (
            <label
              key={mode.value}
              className={cn(
                'flex cursor-pointer gap-3 rounded-lg border p-3',
                settings.defaultMode === mode.value ? 'border-green-600 bg-green-50' : 'border-gray-200 hover:bg-gray-50',
                disabled && 'cursor-not-allowed'
              )}
            >
              <input
                type="radio"
                name="defaultMode"
                className="mt-0.5 text-green-600 focus:ring-green-500"
                checked={settings.defaultMode === mode.value}
                disabled={disabled}
                onChange={() => set('defaultMode', mode.value)}
              />
              <span>
                <span className="block text-sm font-medium text-gray-900">{mode.label}</span>
                <span className="block text-xs text-gray-500">{mode.description}</span>
              </span>
            </label>
          ))}
        </div>
      </Section>

      <Section title="Reactions" description="When off, nobody can react to any announcement, whatever its mode.">
        <Toggle label="Allow reactions" checked={settings.reactionsEnabled} disabled={disabled} onChange={toggle('reactionsEnabled')} />
        <fieldset disabled={disabled || !settings.reactionsEnabled}>
          <legend className="mb-2 text-xs font-medium text-gray-700">Reactions tenants can use</legend>
          <div className="flex flex-wrap gap-2">
            {REACTION_TYPES.map((type) => {
              const on = settings.reactionTypes.includes(type.value)
              return (
                <label key={type.value} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm', on ? 'border-green-600 bg-green-50 text-green-800' : 'border-gray-200 text-gray-600')}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={(event) => toggleReaction(type.value, event.target.checked)} disabled={on && settings.reactionTypes.length === 1} />
                  <span aria-hidden="true">{type.emoji}</span> {type.label}
                </label>
              )
            })}
          </div>
        </fieldset>
      </Section>

      <Section title="Comments" description="When off, nobody can comment on any announcement, whatever its mode.">
        <Toggle label="Allow comments" checked={settings.commentsEnabled} disabled={disabled} onChange={toggle('commentsEnabled')} />
        <Toggle label="Allow replies" description="Tenants and staff can reply to a comment (one level)." checked={settings.repliesEnabled} disabled={disabled || !settings.commentsEnabled} onChange={toggle('repliesEnabled')} />
        <Toggle label="Tenants can edit their own comments" checked={settings.editOwnComments} disabled={disabled || !settings.commentsEnabled} onChange={toggle('editOwnComments')} />
        <Toggle label="Tenants can delete their own comments" checked={settings.deleteOwnComments} disabled={disabled || !settings.commentsEnabled} onChange={toggle('deleteOwnComments')} />
        <Toggle label="Moderation" description="Staff with the Moderate comments permission can hide or remove comments." checked={settings.moderationEnabled} disabled={disabled} onChange={toggle('moderationEnabled')} />
      </Section>

      <Section title="Visibility between companies">
        <Toggle
          label="Tenants see other companies' comments and reactions"
          description="Off: each company sees only its own comments and reactions, and the replies of the property management office."
          checked={settings.crossCompanyVisibility}
          disabled={disabled}
          onChange={toggle('crossCompanyVisibility')}
        />
      </Section>

      <Section title="Notifications">
        <Toggle label="Notify tenants of new announcements" description="An in-app notification when a Tenant Portal announcement is published." checked={settings.notifyTenantsOnPublish} disabled={disabled} onChange={toggle('notifyTenantsOnPublish')} />
        <Toggle label="Notify comment authors of replies" checked={settings.notifyOnReply} disabled={disabled} onChange={toggle('notifyOnReply')} />
        <Toggle label="Notify announcement managers of tenant comments" checked={settings.notifyStaffOnComment} disabled={disabled} onChange={toggle('notifyStaffOnComment')} />
      </Section>

      {message && (
        <p role={message.type === 'error' ? 'alert' : 'status'} className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}>
          {message.text}
        </p>
      )}
      {canEdit && (
        <div className="flex justify-end">
          <BusyButton type="submit" className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800" busy={busy} busyLabel="Saving…">
            Save settings
          </BusyButton>
        </div>
      )}
    </form>
  )
}
