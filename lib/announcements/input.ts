/**
 * Announcement editor input (Admin Portal, D35). Pure and client-safe: the API routes validate with it.
 */
import { parseRichTextDoc, isEmptyDoc, type RichTextDoc } from '@/lib/rich-text/schema'
import { isEngagementMode, type EngagementMode } from './settings'
import type { AnnouncementChannels, AudienceType } from './visibility'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const MAX_PINNED = 3
export const MAX_ATTACHMENTS = 10
export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024

export interface AnnouncementFields {
  title?: string
  body?: RichTextDoc
  body_text?: string
  audience_type?: AudienceType
  channels?: AnnouncementChannels
  engagement_mode?: EngagementMode | null
}

export interface ParsedAnnouncementInput {
  fields: AnnouncementFields
  /** Present when the audience is being set: the companies / floors it targets. */
  companyIds?: string[]
  floorIds?: string[]
  imageUrls?: string[]
}

function uuidList(value: unknown, label: string): string[] | { error: string } {
  if (!Array.isArray(value)) return { error: `Choose the ${label}.` }
  if (!value.every((item) => typeof item === 'string' && UUID.test(item))) return { error: `Invalid ${label}.` }
  const ids = [...new Set((value as string[]).map((item) => item.toLowerCase()))]
  if (ids.length > 500) return { error: `Too many ${label}.` }
  return ids
}

/**
 * Validates the announcement fields present in a request body (PATCH semantics). `normalizeImage` returns the
 * stored URL of an image the announcement owns, or null (other images are dropped from the text).
 */
export function parseAnnouncementInput(
  body: unknown,
  options: { normalizeImage: (src: string) => string | null }
): ParsedAnnouncementInput | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid request.' }
  const input = body as Record<string, unknown>
  const result: ParsedAnnouncementInput = { fields: {} }

  if ('title' in input) {
    if (typeof input.title !== 'string') return { error: 'Enter a title.' }
    const title = input.title.trim().replace(/\s+/g, ' ')
    if (!title) return { error: 'Enter a title.' }
    if (title.length > 200) return { error: 'The title must be at most 200 characters.' }
    result.fields.title = title
  }

  if ('body' in input) {
    const parsed = parseRichTextDoc(input.body, options)
    if (!parsed.ok) return { error: parsed.error }
    result.fields.body = parsed.doc
    result.fields.body_text = parsed.text
    result.imageUrls = parsed.imageUrls
  }

  if ('audienceType' in input) {
    const audience = input.audienceType
    if (audience !== 'all' && audience !== 'companies' && audience !== 'floors') return { error: 'Choose who receives the announcement.' }
    result.fields.audience_type = audience
    if (audience === 'companies') {
      const ids = uuidList(input.companyIds, 'companies')
      if ('error' in ids) return ids
      result.companyIds = ids
      result.floorIds = []
    } else if (audience === 'floors') {
      const ids = uuidList(input.floorIds, 'floors')
      if ('error' in ids) return ids
      result.floorIds = ids
      result.companyIds = []
    } else {
      result.companyIds = []
      result.floorIds = []
    }
  }

  if ('channels' in input) {
    const channels = input.channels
    if (channels !== 'portal' && channels !== 'email' && channels !== 'both') return { error: 'Choose how to send the announcement.' }
    result.fields.channels = channels
  }

  if ('engagementMode' in input) {
    if (input.engagementMode === null || input.engagementMode === '') result.fields.engagement_mode = null
    else if (isEngagementMode(input.engagementMode)) result.fields.engagement_mode = input.engagementMode
    else return { error: 'Choose how tenants can engage.' }
  }

  return result
}

export interface PublishCheck {
  title: string
  body: RichTextDoc
  audience_type: AudienceType
  companyCount: number
  floorCount: number
}

/** What still prevents publishing, or null when the announcement can be published. */
export function publishBlocker(announcement: PublishCheck): string | null {
  if (!announcement.title.trim()) return 'Add a title before publishing.'
  if (isEmptyDoc(announcement.body)) return 'Write the announcement before publishing.'
  if (announcement.audience_type === 'companies' && announcement.companyCount === 0) return 'Choose at least one company.'
  if (announcement.audience_type === 'floors' && announcement.floorCount === 0) return 'Choose at least one floor.'
  return null
}

/** Validates a publish request: now, or an ISO time in the future (at most a year ahead). */
export function parsePublishAt(value: unknown, now: Date = new Date()): { publishAt: string } | { error: string } {
  if (value === undefined || value === null || value === '') return { publishAt: now.toISOString() }
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return { error: 'Choose a valid date and time.' }
  const time = Date.parse(value)
  // A time within the next minute is treated as now
  if (time <= now.getTime() + 60_000) return { publishAt: now.toISOString() }
  if (time > now.getTime() + 366 * 24 * 60 * 60 * 1000) return { error: 'Schedule at most a year ahead.' }
  return { publishAt: new Date(time).toISOString() }
}
