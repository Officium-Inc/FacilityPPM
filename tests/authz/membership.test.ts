import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { resolveMembership } from '@/lib/authz/actor'

/**
 * resolveMembership() against a stub service client: each table answers a fixed result, and the columns each
 * query selected are recorded (PostgREST refuses an embed of two tables linked by more than one foreign key).
 */
type Result = { data: unknown; error: { message: string } | null }

function stubService(results: Record<string, Result>) {
  const selected: Record<string, string[]> = {}
  const from = (table: string) => {
    const query = {
      select: (columns = '*') => { (selected[table] ??= []).push(columns); return query },
      eq: () => query,
      in: () => query,
      maybeSingle: () => query,
      then: (resolve: (value: Result) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(results[table] ?? { data: null, error: null }).then(resolve, reject),
    }
    return query
  }
  return { service: { from } as unknown as SupabaseClient, selected }
}

const ADMIN_ROLE = {
  id: 'role-admin', property_id: 'p1', name: 'Administrator', description: null, portal: 'staff',
  work_type: 'none', system_key: 'admin', is_locked: true, updated_at: null, property_role_permissions: [],
}
const TENANT_ROLE = {
  id: 'role-tenant', property_id: 'p1', name: 'Tenant', description: null, portal: 'tenant',
  work_type: 'none', system_key: 'tenant', is_locked: false, updated_at: null,
  property_role_permissions: [{ permission_key: 'workRequest.view', scope: 'company' }],
}

const user = (meta: Record<string, unknown>) => ({ id: 'u1', email: 'owner@example.com', app_metadata: meta }) as unknown as User
const memberRow = (extra: Record<string, unknown> = {}) => ({
  id: 'e1', full_name: 'Org Owner', email: 'owner@example.com', is_active: true, company_id: null,
  property: { organization_id: 'org-1' }, property_role: ADMIN_ROLE, ...extra,
})

describe('resolveMembership', () => {
  it('never embeds tenant_companies in the member query (ambiguous since migration 029)', async () => {
    const { service, selected } = stubService({ engineers: { data: memberRow(), error: null } })
    await resolveMembership(service, user({ org_ids: ['org-1'] }), 'p1')
    expect(selected.engineers?.length).toBeGreaterThan(0)
    for (const columns of selected.engineers) expect(columns).not.toMatch(/tenant_companies/)
  })

  it('lets an Org Admin into a property of their organization through the org-managed Administrator row', async () => {
    const { service } = stubService({ engineers: { data: memberRow({ org_member_id: 'om-1' }), error: null } })
    const membership = await resolveMembership(service, user({ property_ids: [], org_ids: ['org-1'] }), 'p1')
    expect(membership).toMatchObject({ status: 'ok', actor: { kind: 'member', isAdministrator: true, propertyId: 'p1' } })
  })

  it('refuses a property of another organization', async () => {
    const { service } = stubService({ engineers: { data: memberRow({ property: { organization_id: 'org-2' } }), error: null } })
    expect(await resolveMembership(service, user({ org_ids: ['org-1'] }), 'p1'))
      .toEqual({ status: 'no-access', reason: 'other-organization' })
  })

  it('fails closed and logs when the member query errors', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { service } = stubService({ engineers: { data: null, error: { message: 'Could not embed' } } })
    expect(await resolveMembership(service, user({ property_ids: ['p1'] }), 'p1'))
      .toEqual({ status: 'no-access', reason: 'lookup-failed' })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it('links a tenant to their company only while the company is active (D19)', async () => {
    const tenantRow = memberRow({ property_role: TENANT_ROLE, company_id: 'c1' })
    const active = stubService({ engineers: { data: tenantRow, error: null }, tenant_companies: { data: { is_active: true }, error: null } })
    expect(await resolveMembership(active.service, user({ property_ids: ['p1'] }), 'p1'))
      .toMatchObject({ status: 'ok', actor: { portal: 'tenant', companyId: 'c1' } })

    const inactive = stubService({ engineers: { data: tenantRow, error: null }, tenant_companies: { data: { is_active: false }, error: null } })
    expect(await resolveMembership(inactive.service, user({ property_ids: ['p1'] }), 'p1'))
      .toMatchObject({ status: 'ok', actor: { portal: 'tenant', companyId: null } })
  })
})
