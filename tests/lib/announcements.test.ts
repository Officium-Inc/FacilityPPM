import { describe, expect, it } from 'vitest'
import { parseAnnouncementInput, parsePublishAt, publishBlocker } from '@/lib/announcements/input'
import {
  DEFAULT_ANNOUNCEMENT_SETTINGS,
  parseAnnouncementSettings,
  settingsFromRow,
  settingsToRow,
  type AnnouncementSettings,
} from '@/lib/announcements/settings'
import {
  canSeeComment,
  canSeeReaction,
  displayStatus,
  isVisibleToCompany,
  resolveEngagement,
  targetsCompany,
} from '@/lib/announcements/visibility'
import { describeAuditEntry } from '@/lib/provider/audit-labels'

const NOW = new Date('2026-12-04T02:00:00Z')
const PAST = '2026-12-03T00:00:00Z'
const FUTURE = '2026-12-05T00:00:00Z'

const COMPANY = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const FLOOR = '33333333-3333-4333-8333-333333333333'

describe('displayStatus', () => {
  it('derives scheduled from a future publish time', () => {
    expect(displayStatus({ status: 'draft', publish_at: null }, NOW)).toBe('draft')
    expect(displayStatus({ status: 'published', publish_at: FUTURE }, NOW)).toBe('scheduled')
    expect(displayStatus({ status: 'published', publish_at: PAST }, NOW)).toBe('published')
    expect(displayStatus({ status: 'archived', publish_at: PAST }, NOW)).toBe('archived')
  })
})

describe('audience', () => {
  it('targets all, chosen companies, or the companies on chosen floors', () => {
    expect(targetsCompany({ audience_type: 'all', companyIds: [], floorIds: [] }, COMPANY, [])).toBe(true)
    expect(targetsCompany({ audience_type: 'companies', companyIds: [COMPANY], floorIds: [] }, COMPANY, [])).toBe(true)
    expect(targetsCompany({ audience_type: 'companies', companyIds: [OTHER], floorIds: [] }, COMPANY, [])).toBe(false)
    expect(targetsCompany({ audience_type: 'floors', companyIds: [], floorIds: [FLOOR] }, COMPANY, [FLOOR])).toBe(true)
    expect(targetsCompany({ audience_type: 'floors', companyIds: [], floorIds: [FLOOR] }, COMPANY, [])).toBe(false)
  })

  it('shows tenants only live announcements for their company', () => {
    const all = { audience_type: 'all' as const, companyIds: [], floorIds: [] }
    expect(isVisibleToCompany({ status: 'published', publish_at: PAST }, all, COMPANY, [], NOW)).toBe(true)
    expect(isVisibleToCompany({ status: 'published', publish_at: FUTURE }, all, COMPANY, [], NOW)).toBe(false)
    expect(isVisibleToCompany({ status: 'draft', publish_at: null }, all, COMPANY, [], NOW)).toBe(false)
    expect(isVisibleToCompany({ status: 'archived', publish_at: PAST }, all, COMPANY, [], NOW)).toBe(false)
  })
})

describe('resolveEngagement', () => {
  const settings: AnnouncementSettings = { ...DEFAULT_ANNOUNCEMENT_SETTINGS }

  it('uses the announcement mode, or the default', () => {
    expect(resolveEngagement(settings, { engagement_mode: null, status: 'published' })).toMatchObject({ mode: 'full', reactions: true, comments: true, replies: true })
    expect(resolveEngagement(settings, { engagement_mode: 'read_only', status: 'published' })).toMatchObject({ reactions: false, comments: false, replies: false })
    expect(resolveEngagement(settings, { engagement_mode: 'reactions', status: 'published' })).toMatchObject({ reactions: true, comments: false })
    expect(resolveEngagement(settings, { engagement_mode: 'comments', status: 'published' })).toMatchObject({ reactions: false, comments: true, reactionTypes: [] })
  })

  it('applies the global switches over any mode', () => {
    const off = { ...settings, reactionsEnabled: false, repliesEnabled: false, editOwnComments: false }
    expect(resolveEngagement(off, { engagement_mode: 'full', status: 'published' })).toMatchObject({ reactions: false, comments: true, replies: false, editOwn: false, deleteOwn: true })
    expect(resolveEngagement({ ...settings, commentsEnabled: false }, { engagement_mode: 'full', status: 'published' })).toMatchObject({ comments: false, replies: false, editOwn: false, deleteOwn: false })
  })

  it('makes archived announcements read-only', () => {
    expect(resolveEngagement(settings, { engagement_mode: 'full', status: 'archived' })).toMatchObject({ reactions: false, comments: false })
  })
})

describe('comment and reaction visibility', () => {
  const tenant = { kind: 'tenant' as const, companyId: COMPANY, engineerId: 'me' }
  const comment = (overrides: Partial<Parameters<typeof canSeeComment>[0]> = {}) => ({
    author_company_id: OTHER,
    author_engineer_id: 'someone',
    status: 'visible' as const,
    deleted_at: null,
    ...overrides,
  })

  it('lets staff see everything', () => {
    expect(canSeeComment(comment({ status: 'removed' }), { kind: 'staff' }, false)).toBe(true)
  })

  it('shows tenants management, their company, and others only with cross-company visibility', () => {
    expect(canSeeComment(comment({ author_company_id: null }), tenant, false)).toBe(true)
    expect(canSeeComment(comment({ author_company_id: COMPANY }), tenant, false)).toBe(true)
    expect(canSeeComment(comment(), tenant, false)).toBe(false)
    expect(canSeeComment(comment(), tenant, true)).toBe(true)
    expect(canSeeReaction({ company_id: OTHER }, tenant, false)).toBe(false)
    expect(canSeeReaction({ company_id: OTHER }, tenant, true)).toBe(true)
  })

  it('hides moderated and deleted comments from other tenants, not from their author', () => {
    expect(canSeeComment(comment({ author_company_id: COMPANY, status: 'hidden' }), tenant, true)).toBe(false)
    expect(canSeeComment(comment({ author_company_id: COMPANY, deleted_at: PAST }), tenant, true)).toBe(false)
    expect(canSeeComment(comment({ author_engineer_id: 'me', status: 'hidden' }), tenant, false)).toBe(true)
  })
})

describe('parseAnnouncementInput', () => {
  const options = { normalizeImage: () => null }

  it('validates the fields that are present', () => {
    const result = parseAnnouncementInput({ title: '  Fire   drill ', channels: 'both', engagementMode: '' }, options)
    expect(result).toEqual({ fields: { title: 'Fire drill', channels: 'both', engagement_mode: null } })
  })

  it('requires the audience targets of the chosen audience', () => {
    expect(parseAnnouncementInput({ audienceType: 'companies' }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput({ audienceType: 'companies', companyIds: ['not-a-uuid'] }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput({ audienceType: 'floors', floorIds: [FLOOR, FLOOR.toUpperCase()] }, options)).toMatchObject({ floorIds: [FLOOR], companyIds: [] })
    expect(parseAnnouncementInput({ audienceType: 'all', companyIds: [COMPANY] }, options)).toMatchObject({ companyIds: [], floorIds: [] })
  })

  it('rejects invalid values', () => {
    expect(parseAnnouncementInput({ title: ' ' }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput({ title: 'x'.repeat(201) }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput({ channels: 'sms' }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput({ engagementMode: 'everything' }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput({ audienceType: 'building' }, options)).toHaveProperty('error')
    expect(parseAnnouncementInput('nope', options)).toHaveProperty('error')
  })

  it('parses the body into a clean document with its text', () => {
    const result = parseAnnouncementInput({ body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } }, options)
    expect(result).toMatchObject({ fields: { body_text: 'Hello' }, imageUrls: [] })
  })
})

describe('publishing', () => {
  const body = { type: 'doc' as const, content: [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text: 'Hi' }] }] }

  it('needs a title, text and a non-empty audience', () => {
    expect(publishBlocker({ title: 'A', body, audience_type: 'all', companyCount: 0, floorCount: 0 })).toBeNull()
    expect(publishBlocker({ title: ' ', body, audience_type: 'all', companyCount: 0, floorCount: 0 })).not.toBeNull()
    expect(publishBlocker({ title: 'A', body: { type: 'doc', content: [] }, audience_type: 'all', companyCount: 0, floorCount: 0 })).not.toBeNull()
    expect(publishBlocker({ title: 'A', body, audience_type: 'companies', companyCount: 0, floorCount: 2 })).not.toBeNull()
    expect(publishBlocker({ title: 'A', body, audience_type: 'floors', companyCount: 2, floorCount: 0 })).not.toBeNull()
  })

  it('publishes now, or schedules within a year', () => {
    expect(parsePublishAt(null, NOW)).toEqual({ publishAt: NOW.toISOString() })
    expect(parsePublishAt(new Date(NOW.getTime() + 30_000).toISOString(), NOW)).toEqual({ publishAt: NOW.toISOString() })
    expect(parsePublishAt(FUTURE, NOW)).toEqual({ publishAt: new Date(FUTURE).toISOString() })
    expect(parsePublishAt('2030-01-01T00:00:00Z', NOW)).toHaveProperty('error')
    expect(parsePublishAt('soon', NOW)).toHaveProperty('error')
  })
})

describe('announcement settings', () => {
  it('reads defaults when the property has no row yet', () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_ANNOUNCEMENT_SETTINGS)
  })

  it('round-trips through the database row', () => {
    const settings = { ...DEFAULT_ANNOUNCEMENT_SETTINGS, defaultMode: 'comments' as const, crossCompanyVisibility: true, reactionTypes: ['thanks', 'like'] as const }
    const row = settingsToRow({ ...settings, reactionTypes: [...settings.reactionTypes] })
    expect(settingsFromRow(row)).toEqual({ ...settings, reactionTypes: ['like', 'thanks'] })
  })

  it('validates the settings form', () => {
    const input = { ...DEFAULT_ANNOUNCEMENT_SETTINGS }
    expect(parseAnnouncementSettings(input)).toEqual({ settings: DEFAULT_ANNOUNCEMENT_SETTINGS })
    expect(parseAnnouncementSettings({ ...input, defaultMode: 'loud' })).toHaveProperty('error')
    expect(parseAnnouncementSettings({ ...input, reactionTypes: [] })).toHaveProperty('error')
    expect(parseAnnouncementSettings({ ...input, reactionTypes: ['angry'] })).toHaveProperty('error')
    expect(parseAnnouncementSettings({ ...input, moderationEnabled: 'yes' })).toHaveProperty('error')
  })
})

describe('announcement audit labels', () => {
  it('describes announcement changes', () => {
    expect(describeAuditEntry({ action: 'announcement.published', metadata: { title: 'Water' } })).toBe('Announcement "Water" published')
    expect(describeAuditEntry({ action: 'announcement.comment_hidden', metadata: { title: 'Water', comment_author: 'Ana', reason: 'Off-topic' } })).toBe(
      'Comment by Ana on "Water" hidden — Off-topic'
    )
    expect(describeAuditEntry({ action: 'announcement_settings.updated', metadata: {} })).toBe('Announcement settings updated')
  })
})
