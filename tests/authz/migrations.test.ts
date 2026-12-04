import { describe, expect, it } from 'vitest'
import type { Permissions } from '@/lib/authz/catalog'
import { blocks, markerCounts, migrationFiles, readMigration, templatesHistory } from '../helpers/migrations'

/** Grants of `next` that `previous` does not have, per system key. */
function added(previous: Record<string, Permissions>, next: Record<string, Permissions>) {
  const result: Record<string, Permissions> = {}
  for (const [role, grants] of Object.entries(next)) {
    for (const [key, scope] of Object.entries(grants)) {
      if (previous[role]?.[key as keyof Permissions] === scope) continue
      result[role] = { ...(result[role] ?? {}), [key]: scope }
    }
  }
  return result
}

describe('default role seeds across migrations', () => {
  const history = templatesHistory()

  it('starts with migration 026', () => {
    expect(history[0]?.file).toBe('026_property_roles.sql')
  })

  it('never drops a default grant silently: each TEMPLATES block contains the previous one', () => {
    for (let i = 1; i < history.length; i++) {
      const previous = history[i - 1].grants
      const next = history[i].grants
      for (const [role, grants] of Object.entries(previous)) {
        for (const [key, scope] of Object.entries(grants)) {
          expect(next[role]?.[key as keyof Permissions], `${history[i].file}: ${role} ${key}`).toBe(scope)
        }
      }
    }
  })

  it('backfills existing properties with exactly the grants a migration adds to the templates', () => {
    for (let i = 1; i < history.length; i++) {
      const { file, backfill } = history[i]
      expect(backfill, `${file} needs a BACKFILL block`).not.toBeNull()
      expect(backfill, file).toEqual(added(history[i - 1].grants, history[i].grants))
    }
  })

  it('replaces private.seed_property_roles in every migration that has a TEMPLATES block', () => {
    for (const { file, sql } of history) {
      expect(sql, file).toMatch(/create or replace function private\.seed_property_roles\(target uuid\)/)
    }
  })

  it('pairs every BEGIN marker with an END marker', () => {
    for (const file of migrationFiles()) {
      const sql = readMigration(file)
      for (const tag of ['CATALOG', 'TEMPLATES', 'BACKFILL']) {
        const { begin, end } = markerCounts(sql, tag)
        expect(end, `${file} ${tag}`).toBe(begin)
        expect(blocks(sql, tag), `${file} ${tag}`).toHaveLength(begin)
      }
    }
  })
})
