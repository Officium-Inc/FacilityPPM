import { scopeOf, type Action, type ActorLike } from './permissions'

/** Columns every work order query must select before calling `authorize`/`can` with the row as the record. */
export const WORK_ORDER_SCOPE_COLUMNS = 'id, property_id, engineer_id, requested_by_id, tenant_email, company_id'

/**
 * Restricts a work order list query (already filtered to the property) to the rows `actor` may see with
 * `permission`: property scope sees all, assigned scope only work assigned to them, company scope only their
 * company's. Returns null when the actor may see none (callers show an empty list).
 */
export function applyWorkOrderScope<Q extends { eq(column: string, value: string): Q }>(
  query: Q,
  actor: ActorLike,
  permission: Action = 'workRequest.view'
): Q | null {
  const scope = scopeOf(actor, permission)
  if (!scope) return null
  if (actor.kind === 'provider' || scope === 'property') return query
  if (scope === 'assigned') return actor.engineerId ? query.eq('engineer_id', actor.engineerId) : null
  if (scope === 'company') return actor.companyId ? query.eq('company_id', actor.companyId) : null
  return null
}

/** Columns every form submission query must select before `submissionScopeRecord` / `can` (D38). */
export const FORM_SUBMISSION_SCOPE_COLUMNS = 'id, property_id, company_id, reviewer_id, requested_by, origin, status, revision'

export interface SubmissionScopeFields {
  property_id: string
  company_id: string | null
  reviewer_id: string | null
  requested_by: string | null
}

/**
 * A form submission as a scoped record for `can()`: company scope is the submission's company; assigned scope
 * covers the forms the member reviews or requested (D38).
 */
export function submissionScopeRecord(row: SubmissionScopeFields, actor: ActorLike) {
  const engineerId = actor.kind === 'member' ? actor.engineerId : null
  const mine = Boolean(engineerId) && (row.reviewer_id === engineerId || row.requested_by === engineerId)
  return { property_id: row.property_id, company_id: row.company_id, engineer_id: mine ? engineerId : row.reviewer_id }
}

/**
 * Restricts a form submission list query (already filtered to the property) to what `actor` may see with
 * `permission`: staff never see tenant drafts; assigned scope only forms they review or requested; company scope
 * only their company's. Returns null when the actor may see none.
 */
export function applySubmissionScope<Q extends { eq(column: string, value: string): Q; or(filter: string): Q }>(
  query: Q,
  actor: ActorLike,
  permission: Action = 'forms.view'
): Q | null {
  const scope = scopeOf(actor, permission)
  if (!scope) return null
  if (scope === 'company') return actor.kind === 'member' && actor.companyId ? query.eq('company_id', actor.companyId) : null
  const staffVisible = query.or('origin.eq.requested,status.neq.draft')
  if (actor.kind === 'provider' || scope === 'property') return staffVisible
  if (scope === 'assigned' && actor.engineerId) {
    return staffVisible.or(`reviewer_id.eq.${actor.engineerId},requested_by.eq.${actor.engineerId}`)
  }
  return null
}
