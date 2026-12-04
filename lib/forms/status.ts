/**
 * The life of a tenant form (D38): draft → pending → approved / returned / rejected; a returned form goes back to
 * the tenant and is resubmitted as a new revision; requested forms can be cancelled. Being "seen" by a reviewer
 * is tracked separately and never changes the status. Pure, client-safe; the API routes and RLS follow it.
 */

export type FormStatus = 'draft' | 'pending' | 'approved' | 'returned' | 'rejected' | 'cancelled'
export type FormOrigin = 'tenant' | 'requested'
export type FormAction = 'submit' | 'approve' | 'return' | 'reject' | 'cancel' | 'discard'
export type DecisionAction = 'approve' | 'return' | 'reject'

export const FORM_STATUS_LABELS: Record<FormStatus, string> = {
  draft: 'Drafted',
  pending: 'Pending',
  approved: 'Approved',
  returned: 'Returned for Revision',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

export const FORM_STATUS_STYLES: Record<FormStatus, string> = {
  draft: 'bg-gray-100 text-gray-700',
  pending: 'bg-sky-100 text-sky-800',
  approved: 'bg-green-100 text-green-700',
  returned: 'bg-amber-100 text-amber-800',
  rejected: 'bg-red-100 text-red-700',
  cancelled: 'bg-gray-100 text-gray-500',
}

export function isFormStatus(value: unknown): value is FormStatus {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FORM_STATUS_LABELS, value)
}

export function isDecisionAction(value: unknown): value is DecisionAction {
  return value === 'approve' || value === 'return' || value === 'reject'
}

interface StatusFields {
  status: FormStatus
  origin: FormOrigin
}

/** The status an action leads to, or null when it is not allowed from here (for that side). */
export function nextStatus(current: StatusFields, action: FormAction, side: 'tenant' | 'staff'): FormStatus | 'deleted' | null {
  if (side === 'tenant') {
    if (action === 'submit') return current.status === 'draft' || current.status === 'returned' ? 'pending' : null
    if (action === 'discard') return current.origin === 'tenant' && current.status === 'draft' ? 'deleted' : null
    return null
  }
  switch (action) {
    case 'approve':
      return current.status === 'pending' ? 'approved' : null
    case 'return':
      return current.status === 'pending' ? 'returned' : null
    case 'reject':
      return current.status === 'pending' ? 'rejected' : null
    case 'cancel':
      return current.origin === 'requested' && (current.status === 'draft' || current.status === 'returned' || current.status === 'pending') ? 'cancelled' : null
    default:
      return null
  }
}

/** Returning or rejecting needs remarks for the tenant. */
export function remarksRequired(action: DecisionAction) {
  return action !== 'approve'
}

/** Tenants edit a form while it is a draft or was returned to them. */
export function canTenantEdit(status: FormStatus) {
  return status === 'draft' || status === 'returned'
}

/** Staff never see tenant drafts (the tenant has not shared them yet); requested forms they see from the start. */
export function isStaffVisibleSubmission(row: StatusFields) {
  return row.origin === 'requested' || row.status !== 'draft'
}

export type TenantSection = 'requested' | 'drafts' | 'submitted' | 'approved' | 'closed'

/** Where a submission appears in the tenant's Forms module. */
export function tenantSection(row: StatusFields): TenantSection {
  if (row.status === 'approved') return 'approved'
  if (row.status === 'cancelled') return 'closed'
  if (row.origin === 'requested' && (row.status === 'draft' || row.status === 'returned')) return 'requested'
  if (row.status === 'draft' || row.status === 'returned') return 'drafts'
  return 'submitted'
}

/** A form still waiting on the tenant after its deadline. */
export function isOverdue(row: { status: FormStatus; due_at: string | null }, now: Date = new Date()) {
  return Boolean(row.due_at) && canTenantEdit(row.status) && Date.parse(row.due_at as string) < now.getTime()
}

/** A submitted form no reviewer has opened yet (this revision). */
export function isUnseen(row: { status: FormStatus; seen_at: string | null }) {
  return row.status === 'pending' && !row.seen_at
}

/** Whether the tenant must act on a form (Requires Your Attention / Pending Forms). */
export function needsTenantAction(row: StatusFields) {
  return row.status === 'returned' || (row.origin === 'requested' && row.status === 'draft')
}
