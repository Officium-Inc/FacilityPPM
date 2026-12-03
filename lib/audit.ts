import type { SupabaseClient } from '@supabase/supabase-js'
import { actorRoleLabel, type Actor } from '@/lib/authz/actor'

export interface AuditEntry {
  propertyId: string
  userId: string
  actor: Actor
  /** e.g. `company.updated`; add a label in lib/provider/audit-labels.ts. */
  action: string
  entityType: string
  entityId: string | null
  metadata?: Record<string, unknown>
}

/** Writes one `audit_log` row for an administrative action. Never throws: a failed write is only logged. */
export async function logAudit(service: SupabaseClient, entry: AuditEntry) {
  try {
    const { error } = await service.from('audit_log').insert({
      property_id: entry.propertyId,
      user_id: entry.userId,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      metadata: { ...(entry.metadata ?? {}), actor_name: entry.actor.name, actor_role: actorRoleLabel(entry.actor) },
    })
    if (error) console.error(`[audit] failed to write ${entry.action}:`, error.message)
  } catch (error) {
    console.error(`[audit] failed to write ${entry.action}:`, error instanceof Error ? error.message : error)
  }
}
