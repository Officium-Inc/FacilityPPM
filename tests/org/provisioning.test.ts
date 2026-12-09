import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { repairOrgAdministratorRows } from '@/lib/org/provisioning'

/**
 * A tiny in-memory stand-in for the service client, covering only the queries the provisioning code makes:
 * select with eq/in filters (awaited or maybeSingle), insert and update().eq().
 */
type Row = Record<string, unknown>
type Db = Record<string, Row[]>

function fakeService(db: Db): SupabaseClient {
  let nextId = 1
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = []
    let op: 'select' | 'insert' | 'update' = 'select'
    let values: Row = {}
    let single = false

    const decorate = (row: Row): Row =>
      table === 'organization_members'
        ? { ...row, organization: (db.organizations ?? []).find((org) => org.id === row.organization_id) ?? null }
        : { ...row }

    const run = () => {
      const rows = (db[table] ??= [])
      if (op === 'insert') {
        rows.push({ id: `new-${nextId++}`, ...values })
        return { data: null, error: null }
      }
      const matches = rows.filter((row) => filters.every((keep) => keep(row)))
      if (op === 'update') {
        matches.forEach((row) => Object.assign(row, values))
        return { data: null, error: null }
      }
      const data = matches.map(decorate)
      return { data: single ? data[0] ?? null : data, error: null }
    }

    const query = {
      select: () => query,
      insert: (row: Row) => { op = 'insert'; values = row; return query },
      update: (row: Row) => { op = 'update'; values = row; return query },
      eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query },
      in: (column: string, list: unknown[]) => { filters.push((row) => list.includes(row[column])); return query },
      maybeSingle: () => { single = true; return query },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve().then(run).then(resolve, reject),
    }
    return query
  }
  return { from } as unknown as SupabaseClient
}

const USER = 'user-owner'
const FUTURE = '2999-12-31T15:59:59.999Z'

function baseDb(): Db {
  return {
    organizations: [
      { id: 'org-1', license_status: 'active', license_expires_at: FUTURE },
      { id: 'org-2', license_status: 'suspended', license_expires_at: null },
    ],
    organization_members: [
      { id: 'om-1', organization_id: 'org-1', user_id: USER, email: 'owner@example.com', full_name: 'Org Owner', org_role: 'owner', is_active: true },
      { id: 'om-2', organization_id: 'org-2', user_id: USER, email: 'owner@example.com', full_name: 'Org Owner', org_role: 'owner', is_active: true },
    ],
    properties: [
      { id: 'p1', organization_id: 'org-1' },
      { id: 'p2', organization_id: 'org-1' },
      { id: 'p3', organization_id: 'org-2' },
    ],
    property_roles: [
      { id: 'admin-p1', property_id: 'p1', system_key: 'admin' },
      { id: 'pm-p1', property_id: 'p1', system_key: 'property_manager' },
      { id: 'admin-p2', property_id: 'p2', system_key: 'admin' },
      { id: 'admin-p3', property_id: 'p3', system_key: 'admin' },
    ],
    engineers: [],
  }
}

const rowsOf = (db: Db, propertyId: string) => db.engineers.filter((row) => row.user_id === USER && row.property_id === propertyId)

describe('repairOrgAdministratorRows (D30)', () => {
  it('creates the missing Administrator rows of an active Owner in every property of the organization', async () => {
    const db = baseDb()
    const result = await repairOrgAdministratorRows(fakeService(db), USER)

    expect(result).toEqual({ changed: 2, errors: [] })
    for (const [propertyId, roleId] of [['p1', 'admin-p1'], ['p2', 'admin-p2']]) {
      expect(rowsOf(db, propertyId)).toEqual([
        expect.objectContaining({ property_role_id: roleId, is_active: true, org_member_id: 'om-1', email: 'owner@example.com' }),
      ])
    }
  })

  it('does nothing for an organization whose license is suspended or expired', async () => {
    const db = baseDb()
    db.organizations[0].license_expires_at = '2020-01-01T00:00:00.000Z'
    await repairOrgAdministratorRows(fakeService(db), USER)
    expect(db.engineers).toEqual([])
  })

  it('ignores deactivated Org Admin memberships', async () => {
    const db = baseDb()
    db.organization_members[0].is_active = false
    expect(await repairOrgAdministratorRows(fakeService(db), USER)).toEqual({ changed: 0, errors: [] })
    expect(db.engineers).toEqual([])
  })

  it('gives the Administrator role back to an org-managed row that lost it', async () => {
    const db = baseDb()
    db.engineers.push(
      { id: 'e1', property_id: 'p1', user_id: USER, property_role_id: null, is_active: true, company_id: null, org_member_id: 'om-1', org_restore: null },
      { id: 'e2', property_id: 'p2', user_id: USER, property_role_id: 'admin-p2', is_active: true, company_id: null, org_member_id: 'om-1', org_restore: null },
    )
    const result = await repairOrgAdministratorRows(fakeService(db), USER)

    expect(result.changed).toBe(1)
    expect(rowsOf(db, 'p1')).toEqual([expect.objectContaining({ id: 'e1', property_role_id: 'admin-p1', is_active: true })])
    expect(rowsOf(db, 'p2')).toEqual([expect.objectContaining({ id: 'e2', property_role_id: 'admin-p2' })])
  })

  it('never reactivates a row or takes over the user’s own row', async () => {
    const db = baseDb()
    db.engineers.push(
      { id: 'e1', property_id: 'p1', user_id: USER, property_role_id: 'admin-p1', is_active: false, company_id: null, org_member_id: 'om-1', org_restore: null },
      { id: 'e2', property_id: 'p2', user_id: USER, property_role_id: 'pm-p2', is_active: true, company_id: null, org_member_id: null, org_restore: null },
    )
    const before = JSON.stringify(db.engineers)
    expect(await repairOrgAdministratorRows(fakeService(db), USER)).toEqual({ changed: 0, errors: [] })
    expect(JSON.stringify(db.engineers)).toBe(before)
  })

  it('with a property, repairs only that property, and nothing outside the user’s organizations', async () => {
    const db = baseDb()
    expect((await repairOrgAdministratorRows(fakeService(db), USER, { propertyId: 'p2' })).changed).toBe(1)
    expect(rowsOf(db, 'p1')).toEqual([])
    expect(rowsOf(db, 'p2')).toHaveLength(1)

    db.organization_members = db.organization_members.filter((member) => member.organization_id !== 'org-1')
    db.engineers = []
    expect((await repairOrgAdministratorRows(fakeService(db), USER, { propertyId: 'p1' })).changed).toBe(0)
    expect(db.engineers).toEqual([])
  })

  it('is idempotent', async () => {
    const db = baseDb()
    await repairOrgAdministratorRows(fakeService(db), USER)
    expect(await repairOrgAdministratorRows(fakeService(db), USER)).toEqual({ changed: 0, errors: [] })
    expect(db.engineers).toHaveLength(2)
  })
})
