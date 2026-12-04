import { describe, expect, it } from 'vitest'
import { can, rolePermissions, type ActorLike, type MemberActorLike } from '@/lib/authz/permissions'
import { applySubmissionScope, submissionScopeRecord } from '@/lib/authz/records'
import { ROLE_TEMPLATES, type SystemRoleKey } from '@/lib/authz/templates'

/** Form submission scope (D38): who sees which forms, and the list filter that mirrors it. */

const PROPERTY = 'prop-1'

function member(role: SystemRoleKey, overrides: Partial<Omit<MemberActorLike, 'kind'>> = {}): MemberActorLike {
  const template = ROLE_TEMPLATES[role]
  return {
    kind: 'member',
    portal: template.portal,
    permissions: rolePermissions({ portal: template.portal, locked: template.locked, permissions: template.permissions }),
    isAdministrator: template.locked,
    propertyId: PROPERTY,
    engineerId: `eng-${role}`,
    email: `${role}@example.com`,
    companyId: template.portal === 'tenant' ? 'co-1' : null,
    ...overrides,
  }
}

const provider: ActorLike = { kind: 'provider' }
const submission = (overrides: Partial<{ company_id: string; reviewer_id: string | null; requested_by: string | null; property_id: string }> = {}) => ({
  property_id: PROPERTY,
  company_id: 'co-1',
  reviewer_id: null,
  requested_by: null,
  ...overrides,
})

/** Records the filters a query builder receives. */
function recorder() {
  const calls: string[] = []
  const query = {
    eq(column: string, value: string) {
      calls.push(`eq ${column} ${value}`)
      return query
    },
    or(filter: string) {
      calls.push(`or ${filter}`)
      return query
    },
  }
  return { query, calls }
}

describe('submissionScopeRecord', () => {
  it('lets property-scope staff see every form of the property, never another property', () => {
    const manager = member('property_manager')
    expect(can(manager, 'forms.view', submissionScopeRecord(submission(), manager))).toBe(true)
    expect(can(manager, 'forms.view', submissionScopeRecord(submission({ property_id: 'prop-2' }), manager))).toBe(false)
  })

  it('limits assigned-scope staff to forms they review or requested', () => {
    const sg = member('service_group')
    expect(can(sg, 'forms.view', submissionScopeRecord(submission(), sg))).toBe(false)
    expect(can(sg, 'forms.view', submissionScopeRecord(submission({ requested_by: sg.engineerId }), sg))).toBe(true)
    expect(can(sg, 'forms.view', submissionScopeRecord(submission({ reviewer_id: sg.engineerId }), sg))).toBe(true)
    expect(can(sg, 'forms.view', submissionScopeRecord(submission({ reviewer_id: 'someone-else' }), sg))).toBe(false)
  })

  it('limits tenants to their company and lets only tenants submit', () => {
    const tenant = member('tenant')
    expect(can(tenant, 'forms.submit', submissionScopeRecord(submission(), tenant))).toBe(true)
    expect(can(tenant, 'forms.view', submissionScopeRecord(submission({ company_id: 'co-2' }), tenant))).toBe(false)
    const manager = member('property_manager')
    expect(can(manager, 'forms.submit', submissionScopeRecord(submission(), manager))).toBe(false)
  })

  it('keeps the Platform Admin read-only', () => {
    expect(can(provider, 'forms.view', submissionScopeRecord(submission(), provider))).toBe(true)
    for (const action of ['forms.submit', 'forms.review', 'forms.request', 'forms.manage'] as const) {
      expect(can(provider, action, submissionScopeRecord(submission(), provider))).toBe(false)
    }
  })
})

describe('applySubmissionScope', () => {
  it('hides tenant drafts from property-scope staff and the provider', () => {
    for (const actor of [member('admin'), member('head_engineer'), provider]) {
      const { query, calls } = recorder()
      expect(applySubmissionScope(query, actor)).toBe(query)
      expect(calls).toEqual(['or origin.eq.requested,status.neq.draft'])
    }
  })

  it('adds the reviewer/requester filter for assigned scope', () => {
    const sg = member('service_group')
    const { query, calls } = recorder()
    applySubmissionScope(query, sg)
    expect(calls).toEqual(['or origin.eq.requested,status.neq.draft', `or reviewer_id.eq.${sg.engineerId},requested_by.eq.${sg.engineerId}`])
  })

  it('limits tenants to their company (drafts included)', () => {
    const { query, calls } = recorder()
    applySubmissionScope(query, member('tenant'))
    expect(calls).toEqual(['eq company_id co-1'])
  })

  it('returns null for members without forms.view or a company', () => {
    const { query } = recorder()
    expect(applySubmissionScope(query, member('tenant', { companyId: null }))).toBeNull()
    expect(applySubmissionScope(query, member('property_manager', { permissions: {} }))).toBeNull()
  })
})
