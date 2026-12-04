import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeForSlug, type Denied, type Session } from '@/lib/authz/guard'
import type { Actor } from '@/lib/authz/actor'
import { can, type Action } from '@/lib/authz/permissions'
import { announcementFileUrl, fileRouteUrl } from '@/lib/storage-urls'
import { loadCompanyFloors } from '@/lib/structure'
import { EMPTY_DOC, parseRichTextDoc, type RichTextDoc } from '@/lib/rich-text/schema'
import { settingsFromRow, type AnnouncementSettings, type EngagementMode } from './settings'
import type { ClientAttachment } from './types'

export type { ClientAttachment }
import {
  isVisibleToCompany,
  type AnnouncementChannels,
  type AnnouncementStatus,
  type AudienceTargets,
  type AudienceType,
  type CommentViewer,
} from './visibility'

/** Server helpers of the announcement routes and pages (D35). Callers authorize first. */

type Service = SupabaseClient

export const ANNOUNCEMENT_COLUMNS =
  'id, property_id, title, body, body_text, status, publish_at, pinned, pinned_at, audience_type, channels, engagement_mode, author_name, dispatched_at, edited_at, archived_at, created_by, published_by, created_at, updated_at'

export interface AnnouncementRow {
  id: string
  property_id: string
  title: string
  body: RichTextDoc
  body_text: string
  status: AnnouncementStatus
  publish_at: string | null
  pinned: boolean
  pinned_at: string | null
  audience_type: AudienceType
  channels: AnnouncementChannels
  engagement_mode: EngagementMode | null
  author_name: string | null
  dispatched_at: string | null
  edited_at: string | null
  archived_at: string | null
  created_by: string | null
  published_by: string | null
  created_at: string
  updated_at: string
}

export interface AttachmentRow {
  id: string
  announcement_id: string
  kind: 'image' | 'attachment'
  file_url: string
  file_name: string
  mime_type: string
  size_bytes: number
  sort_order: number
}

export const ATTACHMENT_COLUMNS = 'id, announcement_id, kind, file_url, file_name, mime_type, size_bytes, sort_order'

export async function loadAnnouncementSettings(service: Service, propertyId: string): Promise<AnnouncementSettings> {
  const { data, error } = await service.from('announcement_settings').select('*').eq('property_id', propertyId).maybeSingle()
  if (error) console.error('[announcements] failed to load settings:', error.message)
  return settingsFromRow(data as Record<string, unknown> | null)
}

export async function loadAnnouncement(service: Service, propertyId: string, id: string): Promise<AnnouncementRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await service.from('announcements').select(ANNOUNCEMENT_COLUMNS).eq('id', id).eq('property_id', propertyId).maybeSingle()
  return (data as AnnouncementRow | null) ?? null
}

/** Audience targets of announcements (companies and floors), keyed by announcement. */
export async function loadAudienceTargets(service: Service, announcements: Array<Pick<AnnouncementRow, 'id' | 'audience_type'>>) {
  const targets = new Map<string, AudienceTargets>()
  for (const announcement of announcements) {
    targets.set(announcement.id, { audience_type: announcement.audience_type, companyIds: [], floorIds: [] })
  }
  const ids = announcements.filter((item) => item.audience_type !== 'all').map((item) => item.id)
  if (ids.length === 0) return targets
  const [{ data: companies }, { data: floors }] = await Promise.all([
    service.from('announcement_companies').select('announcement_id, company_id').in('announcement_id', ids),
    service.from('announcement_floors').select('announcement_id, floor_id').in('announcement_id', ids),
  ])
  for (const row of companies ?? []) {
    const target = targets.get(row.announcement_id as string)
    if (target) targets.set(row.announcement_id as string, { ...target, companyIds: [...target.companyIds, row.company_id as string] })
  }
  for (const row of floors ?? []) {
    const target = targets.get(row.announcement_id as string)
    if (target) targets.set(row.announcement_id as string, { ...target, floorIds: [...target.floorIds, row.floor_id as string] })
  }
  return targets
}

/** Floors where a company leases a unit now (a floor audience reaches it, D39). */
export async function loadCompanyFloorIds(service: Service, propertyId: string, companyId: string) {
  return (await loadCompanyFloors(service, propertyId, companyId)).map((floor) => floor.id)
}

/** How a member sees comments and reactions: staff see everything, tenants their company (and management). */
export function commentViewerOf(actor: Actor): CommentViewer {
  if (actor.kind === 'member' && actor.portal === 'tenant' && actor.companyId) {
    return { kind: 'tenant', companyId: actor.companyId, engineerId: actor.engineerId }
  }
  return { kind: 'staff' }
}

function notFound(): Denied {
  return { ok: false, response: NextResponse.json({ error: 'Announcement not found.' }, { status: 404 }) }
}

/** Whether a tenant actor may see an announcement now (published, live, audience includes their company). */
export async function isVisibleToTenant(service: Service, actor: Actor, announcement: AnnouncementRow) {
  if (actor.kind !== 'member' || actor.portal !== 'tenant' || !actor.companyId) return false
  const [targets, floorIds] = await Promise.all([
    loadAudienceTargets(service, [announcement]),
    loadCompanyFloorIds(service, announcement.property_id, actor.companyId),
  ])
  const target = targets.get(announcement.id)
  return Boolean(target && isVisibleToCompany(announcement, target, actor.companyId, floorIds))
}

/**
 * Authorizes `action` on one announcement of the property `slug`: staff by their permission; tenants only for
 * announcements they can see (anything else is a 404, drafts included).
 */
export async function authorizeAnnouncement(
  session: Session,
  slug: string,
  id: string,
  action: Action
): Promise<{ ok: true; actor: Actor; propertyId: string; announcement: AnnouncementRow; settings: AnnouncementSettings; viewer: CommentViewer } | Denied> {
  const access = await authorizeForSlug(session, slug, action)
  if (!access.ok) return access
  const announcement = await loadAnnouncement(session.service, access.propertyId, id)
  if (!announcement) return notFound()

  const { actor } = access
  const tenant = actor.kind === 'member' && actor.portal === 'tenant'
  if (tenant && !(await isVisibleToTenant(session.service, actor, announcement))) return notFound()
  // Staff need the permission at property scope (announcements have no assigned scope)
  if (!tenant && !can(actor, action, { property_id: announcement.property_id })) return notFound()

  const settings = await loadAnnouncementSettings(session.service, access.propertyId)
  return { ok: true, actor, propertyId: access.propertyId, announcement, settings, viewer: commentViewerOf(actor) }
}

/** Checks that the audience's companies and floors belong to the property (active companies only). */
export async function validateAudience(service: Service, propertyId: string, companyIds: string[], floorIds: string[]) {
  if (companyIds.length) {
    const { data } = await service
      .from('tenant_companies')
      .select('id')
      .eq('property_id', propertyId)
      .eq('is_active', true)
      .in('id', companyIds)
    if ((data?.length ?? 0) !== companyIds.length) return 'Some of the chosen companies are not active tenants of this property.'
  }
  if (floorIds.length) {
    const { data } = await service.from('floors').select('id').eq('property_id', propertyId).in('id', floorIds)
    if ((data?.length ?? 0) !== floorIds.length) return 'Some of the chosen floors are not floors of this property.'
  }
  return null
}

/** Replaces an announcement's audience targets. */
export async function saveAudience(service: Service, announcement: Pick<AnnouncementRow, 'id' | 'property_id'>, companyIds: string[], floorIds: string[]) {
  await service.from('announcement_companies').delete().eq('announcement_id', announcement.id)
  await service.from('announcement_floors').delete().eq('announcement_id', announcement.id)
  if (companyIds.length) {
    const { error } = await service
      .from('announcement_companies')
      .insert(companyIds.map((companyId) => ({ announcement_id: announcement.id, property_id: announcement.property_id, company_id: companyId })))
    if (error) return error.message
  }
  if (floorIds.length) {
    const { error } = await service
      .from('announcement_floors')
      .insert(floorIds.map((floorId) => ({ announcement_id: announcement.id, property_id: announcement.property_id, floor_id: floorId })))
    if (error) return error.message
  }
  return null
}

/** Active companies the announcement goes to now (floors: their current occupants). */
export async function resolveAudienceCompanyIds(service: Service, announcement: Pick<AnnouncementRow, 'id' | 'property_id' | 'audience_type'>) {
  const { data: active } = await service.from('tenant_companies').select('id').eq('property_id', announcement.property_id).eq('is_active', true)
  const activeIds = new Set((active ?? []).map((row) => row.id as string))
  if (announcement.audience_type === 'all') return [...activeIds]

  const targets = (await loadAudienceTargets(service, [announcement])).get(announcement.id)
  if (!targets) return []
  if (announcement.audience_type === 'companies') return targets.companyIds.filter((id) => activeIds.has(id))
  if (targets.floorIds.length === 0) return []
  // Companies leasing an active unit on one of the floors now (mirrors private.announcement_targets_company, 032)
  const { data: units } = await service
    .from('units')
    .select('id')
    .eq('property_id', announcement.property_id)
    .eq('is_active', true)
    .in('floor_id', targets.floorIds)
  const unitIds = (units ?? []).map((row) => row.id as string)
  if (unitIds.length === 0) return []
  const { data: leases } = await service
    .from('unit_occupancies')
    .select('company_id')
    .eq('property_id', announcement.property_id)
    .in('unit_id', unitIds)
    .is('ends_on', null)
  return [...new Set((leases ?? []).map((row) => row.company_id as string))].filter((id) => activeIds.has(id))
}

/** The body for the browser: images point at the authenticated file route. */
export function bodyForClient(announcement: Pick<AnnouncementRow, 'id' | 'property_id' | 'body'>): RichTextDoc {
  const parsed = parseRichTextDoc(announcement.body ?? EMPTY_DOC, {
    normalizeImage: (src) => {
      const stored = announcementFileUrl(src, announcement.property_id, announcement.id)
      return stored ? fileRouteUrl(stored) : null
    },
  })
  return parsed.ok ? parsed.doc : EMPTY_DOC
}


export function attachmentForClient(row: AttachmentRow): ClientAttachment {
  return { id: row.id, kind: row.kind, name: row.file_name, url: fileRouteUrl(row.file_url), mimeType: row.mime_type, size: Number(row.size_bytes) }
}

export async function loadAttachments(service: Service, announcementIds: string[]) {
  const byAnnouncement = new Map<string, ClientAttachment[]>()
  if (announcementIds.length === 0) return byAnnouncement
  const { data } = await service
    .from('announcement_attachments')
    .select(ATTACHMENT_COLUMNS)
    .in('announcement_id', announcementIds)
    .order('sort_order')
  for (const row of (data ?? []) as AttachmentRow[]) {
    byAnnouncement.set(row.announcement_id, [...(byAnnouncement.get(row.announcement_id) ?? []), attachmentForClient(row)])
  }
  return byAnnouncement
}
