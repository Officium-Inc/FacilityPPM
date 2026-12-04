import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * In-app (bell) notifications (D36). Each row belongs to one member row (`engineers`) of a property. A
 * `dedupeKey` makes an event notify each member once, however often it is retried (migration 030:
 * unique (engineer_id, dedupe_key)). Server-only; callers authorize first.
 */

export type NotificationType = 'mention' | 'assignment' | 'system' | 'announcement' | 'comment' | 'form'

export interface NotificationInput {
  propertyId: string
  engineerId: string
  type: NotificationType
  title: string
  message: string
  /** In-app link (relative path), opened by the bell. */
  link: string | null
  /** e.g. `announcement:<id>`; the same key for the same member is stored once. */
  dedupeKey?: string
}

const CHUNK = 500

/** The Tenant Portal path of a page (`/<slug>/tenant/<path>`). */
export function tenantLink(slug: string, path: string) {
  return `/${slug}/tenant/${path.replace(/^\//, '')}`
}

/** The Admin Portal path of a page (`/<slug>/<path>`). */
export function staffLink(slug: string, path: string) {
  return `/${slug}/${path.replace(/^\//, '')}`
}

/** Rows to store: trimmed texts, one row per member and key. */
export function notificationRows(inputs: NotificationInput[]) {
  const seen = new Set<string>()
  const rows: Array<Record<string, unknown>> = []
  for (const input of inputs) {
    if (!input.engineerId) continue
    const key = input.dedupeKey ? `${input.engineerId}|${input.dedupeKey}` : null
    if (key) {
      if (seen.has(key)) continue
      seen.add(key)
    }
    rows.push({
      property_id: input.propertyId,
      engineer_id: input.engineerId,
      type: input.type,
      title: input.title.slice(0, 200),
      message: input.message.slice(0, 500),
      link: input.link,
      read: false,
      dedupe_key: input.dedupeKey ? input.dedupeKey.slice(0, 200) : null,
    })
  }
  return rows
}

/** Creates notifications, skipping ones already sent for the same key. Returns how many were sent. Never throws. */
export async function notify(service: SupabaseClient, inputs: NotificationInput[]): Promise<number> {
  const rows = notificationRows(inputs)
  let sent = 0
  for (let start = 0; start < rows.length; start += CHUNK) {
    const chunk = rows.slice(start, start + CHUNK)
    try {
      const { data, error } = await service
        .from('notifications')
        .upsert(chunk, { onConflict: 'engineer_id,dedupe_key', ignoreDuplicates: true })
        .select('id')
      if (error) console.error('[notifications] failed to create notifications:', error.message)
      else sent += data?.length ?? 0
    } catch (error) {
      console.error('[notifications] failed to create notifications:', error instanceof Error ? error.message : error)
    }
  }
  return sent
}
