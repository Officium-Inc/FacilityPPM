import type { SupabaseClient } from '@supabase/supabase-js'

/** Server helpers of the Report Settings routes (app/api/properties/[slug]/report-settings/**). */

export const REPORT_MIGRATION_MESSAGE =
  'Report settings need the database update 028_report_settings.sql. Ask your service provider to apply it.'

/** The columns of migration 028 are missing (an unknown column in a select or an update). */
export function isMissingReportColumns(error: { code?: string } | null | undefined) {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

/** Audit entry for a Report Settings change. Never throws. */
export async function logReportSettingsChange(
  service: SupabaseClient,
  entry: { propertyId: string; userId: string; actorRole: string; action: string; metadata: Record<string, unknown> }
) {
  const { error } = await service.from('audit_log').insert({
    property_id: entry.propertyId,
    user_id: entry.userId,
    action: entry.action,
    entity_type: 'property',
    entity_id: entry.propertyId,
    metadata: { ...entry.metadata, actor_role: entry.actorRole },
  })
  if (error) console.error('[report-settings] failed to write audit log:', error.message)
}
