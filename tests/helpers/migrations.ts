import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Permissions } from '@/lib/authz/catalog'

/**
 * Reads the permission seeds of the SQL migrations:
 *   CATALOG:BEGIN/END    permission_keys rows (026, then each migration that adds keys)
 *   TEMPLATES:BEGIN/END  the full default-role grants of private.seed_property_roles() (the latest one applies)
 *   BACKFILL:BEGIN/END   grants added to the default roles of existing properties by that migration
 */

const MIGRATIONS = join(process.cwd(), 'supabase', 'migrations')

export function migrationFiles() {
  return readdirSync(MIGRATIONS).filter((file) => file.endsWith('.sql')).sort()
}

export function readMigration(file: string) {
  return readFileSync(join(MIGRATIONS, file), 'utf8')
}

/**
 * Every `-- <TAG>:BEGIN … -- <TAG>:END` block of a migration. Markers count only on a line of their own, so a
 * comment that mentions "TAG:BEGIN/END" is not a block.
 */
export function blocks(sql: string, tag: string) {
  const pattern = new RegExp(`^[ \\t]*-- ${tag}:BEGIN[ \\t]*\\r?$([\\s\\S]*?)^[ \\t]*-- ${tag}:END[ \\t]*\\r?$`, 'gm')
  return [...sql.matchAll(pattern)].map((match) => match[1])
}

/** How many marker lines of a tag a migration has (BEGIN, END). */
export function markerCounts(sql: string, tag: string) {
  const count = (marker: string) => sql.match(new RegExp(`^[ \\t]*-- ${tag}:${marker}[ \\t]*\\r?$`, 'gm'))?.length ?? 0
  return { begin: count('BEGIN'), end: count('END') }
}

export interface CatalogRow {
  module: string
  label: string
  portals: string[]
  scopes: string[]
}

/** The permission_keys seed of every migration, in order (later rows win). */
export function seededCatalog() {
  const rows = new Map<string, CatalogRow>()
  for (const file of migrationFiles()) {
    for (const block of blocks(readMigration(file), 'CATALOG')) {
      for (const match of block.matchAll(/\('([\w.]+)', '(\w+)', '((?:[^']|'')*)', '\{([^}]*)\}', '\{([^}]*)\}', \d+\)/g)) {
        const [, key, module, label, portals, scopes] = match
        rows.set(key, { module, label: label.replace(/''/g, "'"), portals: portals.split(','), scopes: scopes.split(',') })
      }
    }
  }
  return rows
}

/** `(system_key, permission_key, scope)` tuples of a block, as system key → grants. */
export function parseGrants(block: string): Record<string, Permissions> {
  const grants: Record<string, Record<string, string>> = {}
  for (const match of block.matchAll(/\('(\w+)', '([\w.]+)', '(\w+)'\)/g)) {
    const [, key, permission, scope] = match
    grants[key] = { ...(grants[key] ?? {}), [permission]: scope }
  }
  return grants as Record<string, Permissions>
}

/** Each migration that redefines the default roles, with its full TEMPLATES block, in order. */
export function templatesHistory() {
  return migrationFiles().flatMap((file) => {
    const sql = readMigration(file)
    const [templates] = blocks(sql, 'TEMPLATES')
    if (!templates) return []
    const [backfill] = blocks(sql, 'BACKFILL')
    return [{ file, sql, grants: parseGrants(templates), backfill: backfill ? parseGrants(backfill) : null }]
  })
}

/** The default-role grants new properties get today (the latest TEMPLATES block). */
export function seededTemplates(): Record<string, Permissions> {
  const history = templatesHistory()
  return history[history.length - 1]?.grants ?? {}
}
