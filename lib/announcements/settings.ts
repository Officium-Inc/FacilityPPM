/**
 * Announcement Settings (Settings → Announcement Settings, D35): how tenants may engage with announcements.
 * Pure, client-safe; matches the CHECK constraints of supabase/migrations/030_announcements.sql.
 */

export const ENGAGEMENT_MODES = [
  { value: 'read_only', label: 'Read-only', description: 'Tenants can view announcements but cannot react or comment.' },
  { value: 'reactions', label: 'Reactions only', description: 'Tenants can view and react, but cannot comment.' },
  { value: 'comments', label: 'Comments only', description: 'Tenants can view and comment, without reactions.' },
  { value: 'full', label: 'Full engagement', description: 'Tenants can view, react and comment.' },
] as const

export type EngagementMode = (typeof ENGAGEMENT_MODES)[number]['value']

export function isEngagementMode(value: unknown): value is EngagementMode {
  return ENGAGEMENT_MODES.some((mode) => mode.value === value)
}

export function engagementModeLabel(mode: EngagementMode) {
  return ENGAGEMENT_MODES.find((item) => item.value === mode)?.label ?? mode
}

export const REACTION_TYPES = [
  { value: 'like', label: 'Like', emoji: '👍' },
  { value: 'love', label: 'Love', emoji: '❤️' },
  { value: 'celebrate', label: 'Celebrate', emoji: '🎉' },
  { value: 'insightful', label: 'Insightful', emoji: '💡' },
  { value: 'support', label: 'Support', emoji: '🙌' },
  { value: 'thanks', label: 'Thanks', emoji: '🙏' },
] as const

export type ReactionType = (typeof REACTION_TYPES)[number]['value']

export function isReactionType(value: unknown): value is ReactionType {
  return REACTION_TYPES.some((type) => type.value === value)
}

export function reactionInfo(value: string) {
  return REACTION_TYPES.find((type) => type.value === value) ?? null
}

export interface AnnouncementSettings {
  defaultMode: EngagementMode
  reactionsEnabled: boolean
  commentsEnabled: boolean
  reactionTypes: ReactionType[]
  repliesEnabled: boolean
  editOwnComments: boolean
  deleteOwnComments: boolean
  moderationEnabled: boolean
  /** Tenants see other companies' comments and reactions. */
  crossCompanyVisibility: boolean
  /** Bell notification to the audience when a portal announcement is published. */
  notifyTenantsOnPublish: boolean
  /** Bell notification to a comment's author when someone replies. */
  notifyOnReply: boolean
  /** Bell notification to announcement managers when a tenant comments. */
  notifyStaffOnComment: boolean
}

export const DEFAULT_ANNOUNCEMENT_SETTINGS: AnnouncementSettings = {
  defaultMode: 'full',
  reactionsEnabled: true,
  commentsEnabled: true,
  reactionTypes: ['like', 'love', 'celebrate', 'insightful', 'support'],
  repliesEnabled: true,
  editOwnComments: true,
  deleteOwnComments: true,
  moderationEnabled: true,
  crossCompanyVisibility: false,
  notifyTenantsOnPublish: true,
  notifyOnReply: true,
  notifyStaffOnComment: true,
}

const BOOLEAN_FIELDS = [
  ['reactionsEnabled', 'reactions_enabled'],
  ['commentsEnabled', 'comments_enabled'],
  ['repliesEnabled', 'replies_enabled'],
  ['editOwnComments', 'edit_own_comments'],
  ['deleteOwnComments', 'delete_own_comments'],
  ['moderationEnabled', 'moderation_enabled'],
  ['crossCompanyVisibility', 'cross_company_visibility'],
  ['notifyTenantsOnPublish', 'notify_tenants_on_publish'],
  ['notifyOnReply', 'notify_on_reply'],
  ['notifyStaffOnComment', 'notify_staff_on_comment'],
] as const

/** Settings from an `announcement_settings` row; defaults when the property has none yet. */
export function settingsFromRow(row: Record<string, unknown> | null | undefined): AnnouncementSettings {
  if (!row) return { ...DEFAULT_ANNOUNCEMENT_SETTINGS, reactionTypes: [...DEFAULT_ANNOUNCEMENT_SETTINGS.reactionTypes] }
  const settings: AnnouncementSettings = { ...DEFAULT_ANNOUNCEMENT_SETTINGS }
  if (isEngagementMode(row.default_mode)) settings.defaultMode = row.default_mode
  for (const [key, column] of BOOLEAN_FIELDS) {
    if (typeof row[column] === 'boolean') settings[key] = row[column] as boolean
  }
  const types = Array.isArray(row.reaction_types) ? row.reaction_types.filter(isReactionType) : []
  settings.reactionTypes = types.length ? orderedReactionTypes(types) : [...DEFAULT_ANNOUNCEMENT_SETTINGS.reactionTypes]
  return settings
}

/** The row to store for `settings`. */
export function settingsToRow(settings: AnnouncementSettings): Record<string, unknown> {
  const row: Record<string, unknown> = { default_mode: settings.defaultMode, reaction_types: settings.reactionTypes }
  for (const [key, column] of BOOLEAN_FIELDS) row[column] = settings[key]
  return row
}

function orderedReactionTypes(types: readonly ReactionType[]): ReactionType[] {
  return REACTION_TYPES.map((type) => type.value).filter((value) => types.includes(value))
}

/** Validates the settings sent by the Settings page (every field required). */
export function parseAnnouncementSettings(body: unknown): { settings: AnnouncementSettings } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid settings.' }
  const input = body as Record<string, unknown>
  if (!isEngagementMode(input.defaultMode)) return { error: 'Choose the default engagement.' }
  const settings: AnnouncementSettings = { ...DEFAULT_ANNOUNCEMENT_SETTINGS, defaultMode: input.defaultMode }
  for (const [key] of BOOLEAN_FIELDS) {
    if (typeof input[key] !== 'boolean') return { error: 'Invalid settings.' }
    settings[key] = input[key] as boolean
  }
  if (!Array.isArray(input.reactionTypes) || !input.reactionTypes.every(isReactionType)) {
    return { error: 'Choose the reactions tenants can use.' }
  }
  const types = orderedReactionTypes(input.reactionTypes)
  if (types.length < 1) return { error: 'Choose at least one reaction.' }
  settings.reactionTypes = types
  return { settings }
}
