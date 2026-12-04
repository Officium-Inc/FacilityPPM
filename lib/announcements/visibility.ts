/**
 * Who sees an announcement and what they may do with it (D35). Pure and client-safe; the SQL helpers of
 * migration 030 (`private.visible_announcement_ids()`, the comment and reaction policies) apply the same rules.
 */
import type { AnnouncementSettings, EngagementMode, ReactionType } from './settings'

export type AnnouncementStatus = 'draft' | 'published' | 'archived'
export type AnnouncementDisplayStatus = 'draft' | 'scheduled' | 'published' | 'archived'
export type AudienceType = 'all' | 'companies' | 'floors'
export type AnnouncementChannels = 'portal' | 'email' | 'both'

export const AUDIENCE_LABELS: Record<AudienceType, string> = {
  all: 'All tenant companies',
  companies: 'Selected companies',
  floors: 'Companies on selected floors',
}

export const CHANNEL_LABELS: Record<AnnouncementChannels, string> = {
  portal: 'Tenant Portal',
  email: 'Email',
  both: 'Tenant Portal and email',
}

export const STATUS_LABELS: Record<AnnouncementDisplayStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  archived: 'Archived',
}

export const STATUS_STYLES: Record<AnnouncementDisplayStatus, string> = {
  draft: 'bg-gray-100 text-gray-700',
  scheduled: 'bg-sky-100 text-sky-800',
  published: 'bg-green-100 text-green-700',
  archived: 'bg-gray-100 text-gray-500',
}

export interface AnnouncementTiming {
  status: AnnouncementStatus
  publish_at: string | null
}

/** Draft, scheduled (published with a future time), published or archived. */
export function displayStatus(announcement: AnnouncementTiming, now: Date = new Date()): AnnouncementDisplayStatus {
  if (announcement.status === 'published') {
    return announcement.publish_at && Date.parse(announcement.publish_at) > now.getTime() ? 'scheduled' : 'published'
  }
  return announcement.status
}

/** Whether a published announcement's time has come. */
export function isLive(announcement: AnnouncementTiming, now: Date = new Date()) {
  return displayStatus(announcement, now) === 'published'
}

export interface AudienceTargets {
  audience_type: AudienceType
  companyIds: readonly string[]
  floorIds: readonly string[]
}

/** Whether the audience includes a company that currently occupies `companyFloorIds`. */
export function targetsCompany(targets: AudienceTargets, companyId: string, companyFloorIds: readonly string[]) {
  switch (targets.audience_type) {
    case 'all':
      return true
    case 'companies':
      return targets.companyIds.includes(companyId)
    case 'floors':
      return companyFloorIds.some((floorId) => targets.floorIds.includes(floorId))
  }
}

/** Tenants of a company see an announcement once it is published, its time has come and it targets them. */
export function isVisibleToCompany(
  announcement: AnnouncementTiming,
  targets: AudienceTargets,
  companyId: string,
  companyFloorIds: readonly string[],
  now: Date = new Date()
) {
  return isLive(announcement, now) && targetsCompany(targets, companyId, companyFloorIds)
}

export interface Engagement {
  mode: EngagementMode
  /** Members of the audience may react (and which reactions). */
  reactions: boolean
  reactionTypes: ReactionType[]
  /** Members of the audience may comment. */
  comments: boolean
  replies: boolean
  editOwn: boolean
  deleteOwn: boolean
  /** Staff with announcements.moderate may hide or remove comments. */
  moderation: boolean
  /** Tenants see other companies' comments and reactions. */
  crossCompany: boolean
}

/**
 * What the audience may do with an announcement: its own mode or the property default, limited by the global
 * switches of the settings. Archived announcements are read-only.
 */
export function resolveEngagement(
  settings: AnnouncementSettings,
  announcement: { engagement_mode: EngagementMode | null; status: AnnouncementStatus }
): Engagement {
  const mode = announcement.engagement_mode ?? settings.defaultMode
  const open = announcement.status !== 'archived'
  const reactions = open && settings.reactionsEnabled && (mode === 'reactions' || mode === 'full')
  const comments = open && settings.commentsEnabled && (mode === 'comments' || mode === 'full')
  return {
    mode,
    reactions,
    reactionTypes: reactions ? settings.reactionTypes : [],
    comments,
    replies: comments && settings.repliesEnabled,
    editOwn: comments && settings.editOwnComments,
    deleteOwn: comments && settings.deleteOwnComments,
    moderation: settings.moderationEnabled,
    crossCompany: settings.crossCompanyVisibility,
  }
}

export type CommentViewer =
  | { kind: 'staff' }
  | { kind: 'tenant'; companyId: string; engineerId: string }

export interface CommentVisibilityFields {
  author_company_id: string | null
  author_engineer_id: string | null
  status: 'visible' | 'hidden' | 'removed'
  deleted_at: string | null
}

/**
 * Whether a viewer sees a comment: staff see everything (moderation); tenants see their own comments, and
 * otherwise visible, undeleted comments from management, their company, or anyone when cross-company is on.
 */
export function canSeeComment(comment: CommentVisibilityFields, viewer: CommentViewer, crossCompany: boolean) {
  if (viewer.kind === 'staff') return true
  if (comment.author_engineer_id && comment.author_engineer_id === viewer.engineerId) return true
  if (comment.status !== 'visible' || comment.deleted_at) return false
  return comment.author_company_id === null || comment.author_company_id === viewer.companyId || crossCompany
}

/** Whether a tenant sees another member's reaction (counts follow the same rule). */
export function canSeeReaction(reaction: { company_id: string | null }, viewer: CommentViewer, crossCompany: boolean) {
  if (viewer.kind === 'staff') return true
  return crossCompany || reaction.company_id === viewer.companyId
}
