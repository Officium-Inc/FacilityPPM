import { describe, expect, it } from 'vitest'
import {
  canTenantEdit,
  isFormStatus,
  isOverdue,
  isStaffVisibleSubmission,
  isUnseen,
  needsTenantAction,
  nextStatus,
  remarksRequired,
  tenantSection,
  type FormOrigin,
  type FormStatus,
} from '@/lib/forms/status'

const STATUSES: FormStatus[] = ['draft', 'pending', 'approved', 'returned', 'rejected', 'cancelled']
const row = (status: FormStatus, origin: FormOrigin = 'tenant') => ({ status, origin })

describe('nextStatus', () => {
  it('recognises only real statuses (never prototype keys)', () => {
    for (const status of STATUSES) expect(isFormStatus(status)).toBe(true)
    for (const value of ['constructor', '__proto__', 'toString', '', null]) expect(isFormStatus(value)).toBe(false)
  })

  it('lets tenants submit drafts and returned forms only', () => {
    for (const status of STATUSES) {
      expect(nextStatus(row(status), 'submit', 'tenant')).toBe(status === 'draft' || status === 'returned' ? 'pending' : null)
    }
  })

  it('lets tenants discard only their own drafts, never requested forms', () => {
    expect(nextStatus(row('draft'), 'discard', 'tenant')).toBe('deleted')
    expect(nextStatus(row('draft', 'requested'), 'discard', 'tenant')).toBeNull()
    expect(nextStatus(row('returned'), 'discard', 'tenant')).toBeNull()
  })

  it('never lets tenants decide', () => {
    for (const action of ['approve', 'return', 'reject', 'cancel'] as const) expect(nextStatus(row('pending'), action, 'tenant')).toBeNull()
  })

  it('lets staff decide pending forms only', () => {
    for (const status of STATUSES) {
      const pending = status === 'pending'
      expect(nextStatus(row(status), 'approve', 'staff')).toBe(pending ? 'approved' : null)
      expect(nextStatus(row(status), 'return', 'staff')).toBe(pending ? 'returned' : null)
      expect(nextStatus(row(status), 'reject', 'staff')).toBe(pending ? 'rejected' : null)
    }
  })

  it('lets staff cancel open requested forms only', () => {
    expect(nextStatus(row('draft', 'requested'), 'cancel', 'staff')).toBe('cancelled')
    expect(nextStatus(row('pending', 'requested'), 'cancel', 'staff')).toBe('cancelled')
    expect(nextStatus(row('approved', 'requested'), 'cancel', 'staff')).toBeNull()
    expect(nextStatus(row('pending', 'tenant'), 'cancel', 'staff')).toBeNull()
  })

  it('requires remarks to return or reject', () => {
    expect(remarksRequired('approve')).toBe(false)
    expect(remarksRequired('return')).toBe(true)
    expect(remarksRequired('reject')).toBe(true)
  })
})

describe('visibility and sections', () => {
  it('hides tenant drafts from staff but shows requested ones', () => {
    expect(isStaffVisibleSubmission(row('draft'))).toBe(false)
    expect(isStaffVisibleSubmission(row('draft', 'requested'))).toBe(true)
    for (const status of STATUSES.filter((value) => value !== 'draft')) expect(isStaffVisibleSubmission(row(status))).toBe(true)
  })

  it('places each form in one tenant tab', () => {
    expect(tenantSection(row('draft', 'requested'))).toBe('requested')
    expect(tenantSection(row('returned', 'requested'))).toBe('requested')
    expect(tenantSection(row('draft'))).toBe('drafts')
    expect(tenantSection(row('returned'))).toBe('drafts')
    expect(tenantSection(row('pending'))).toBe('submitted')
    expect(tenantSection(row('rejected'))).toBe('submitted')
    expect(tenantSection(row('approved'))).toBe('approved')
    expect(tenantSection(row('cancelled', 'requested'))).toBe('closed')
  })

  it('flags forms needing the tenant', () => {
    expect(needsTenantAction(row('returned'))).toBe(true)
    expect(needsTenantAction(row('draft', 'requested'))).toBe(true)
    expect(needsTenantAction(row('draft'))).toBe(false)
    expect(needsTenantAction(row('pending', 'requested'))).toBe(false)
    expect(canTenantEdit('returned')).toBe(true)
    expect(canTenantEdit('pending')).toBe(false)
  })
})

describe('deadlines and seen state', () => {
  const now = new Date('2026-12-04T12:00:00Z')

  it('is overdue only while still with the tenant after the deadline', () => {
    expect(isOverdue({ status: 'draft', due_at: '2026-12-04T11:00:00Z' }, now)).toBe(true)
    expect(isOverdue({ status: 'returned', due_at: '2026-12-04T11:00:00Z' }, now)).toBe(true)
    expect(isOverdue({ status: 'pending', due_at: '2026-12-04T11:00:00Z' }, now)).toBe(false)
    expect(isOverdue({ status: 'draft', due_at: '2026-12-05T00:00:00Z' }, now)).toBe(false)
    expect(isOverdue({ status: 'draft', due_at: null }, now)).toBe(false)
  })

  it('counts pending forms nobody has opened as unseen', () => {
    expect(isUnseen({ status: 'pending', seen_at: null })).toBe(true)
    expect(isUnseen({ status: 'pending', seen_at: '2026-12-04T10:00:00Z' })).toBe(false)
    expect(isUnseen({ status: 'approved', seen_at: null })).toBe(false)
  })
})
