export type LicenseStatus = 'active' | 'suspended' | 'trial'

export interface Property {
  id: string
  slug: string
  name: string
  license_status: LicenseStatus
  /** When set and in the past, the license is treated as suspended (D17). */
  license_expires_at?: string | null
  /** The owning organization (migration 025); its license applies too, the most restrictive wins (D29). */
  organization_id?: string | null
  property_type?: string | null
  address: string | null
  city: string | null
  country: string | null
  contact_email: string | null
  contact_phone: string | null
  website: string | null
  legal_name: string | null
  fax: string | null
  work_order_terms: string | null
  created_at: string
}

export type WorkOrderStatus =
  // Legacy statuses (kept for backwards compatibility)
  | 'scheduled'
  | 'on_hold'
  | 'cancelled'
  | 'overdue'
  // New workflow statuses
  | 'new_report'
  | 'inspecting'
  | 'costing'
  | 'pending_approval'
  | 'assigned'
  | 'in_progress'
  | 'svc_submitted'
  | 'signed'
  | 'verified'
  | 'completed'

export type WorkOrderType = 'ppm' | 'reactive' | 'statutory' | 'project'
export type Priority = 'critical' | 'high' | 'medium' | 'low'
export type ExecutionMode = 'in_house' | 'third_party'
export type ChecklistResult = 'pass' | 'fail' | 'na' | null

export interface Site {
  id: string
  property_id: string
  name: string
  address: string | null
  city: string | null
  manager_name: string | null
  created_at: string
  properties?: Property
}

export interface Building {
  id: string
  site_id: string
  name: string
  floors: number | null
  created_at: string
  sites?: Site
}

export interface Asset {
  id: string
  building_id: string
  name: string
  category: string | null
  make: string | null
  model: string | null
  serial_no: string | null
  install_date: string | null
  warranty_expiry: string | null
  location: string | null
  status: 'active' | 'inactive' | 'under_repair' | 'decommissioned'
  qr_code: string | null
  created_at: string
  buildings?: Building
}

export interface Role {
  id: string
  name: 'admin' | 'head_engineer' | 'property_manager' | 'service_group' | 'tenant' | string
  permissions: Record<string, unknown>
}

export interface Floor {
  id: string
  property_id: string
  building_id: string | null
  label: string
  level: number | null
  sort_order: number
  created_at: string
}

export interface TenantCompany {
  id: string
  property_id: string
  name: string
  /** Primary contact (D34). */
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  is_active: boolean
  created_at: string
  // Company profile (migration 029; absent before it is applied)
  legal_name?: string | null
  business_type?: string | null
  industry?: string | null
  business_address?: string | null
  main_phone?: string | null
  fax?: string | null
  tin?: string | null
  company_email?: string | null
  website?: string | null
  other_info?: string | null
  /** Set once the profile was first completed; null while tenants still have to complete the setup (D34). */
  setup_completed_at?: string | null
  setup_completed_by?: string | null
  updated_at?: string
}

/** Kinds of space (D39): leasable suites and residences, the whole-floor unit, and common areas (never leased). */
export type UnitType = 'suite' | 'whole_floor' | 'residence' | 'common_area'

/** A space of a property (032): on a floor, or without one (a house, the parking). */
export interface Unit {
  id: string
  property_id: string
  floor_id: string | null
  label: string
  unit_type: UnitType
  area_sqm: number | string | null
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

/** A lease: a unit leased to a tenant company; at most one open lease (ends_on null) per unit. */
export interface UnitOccupancy {
  id: string
  property_id: string
  unit_id: string
  company_id: string
  starts_on: string
  ends_on: string | null
  created_at: string
}

/** Legacy (021): floor tenants before units; no longer used by the app (032). */
export interface FloorOccupancy {
  id: string
  property_id: string
  floor_id: string
  company_id: string
  starts_on: string
  ends_on: string | null
  created_at: string
}

export interface Engineer {
  id: string
  property_id: string | null
  user_id: string | null
  role_id: string | null
  /** Tenant members belong to one company; null for staff and for tenants not linked yet (D19). */
  company_id?: string | null
  /** Set on Administrator rows that exist because of an Org Admin membership (D30); managed from the organization. */
  org_member_id?: string | null
  /** The member's property role (D32). */
  property_role_id?: string | null
  full_name: string
  email: string
  phone: string | null
  certifications: string | null
  is_active: boolean
  created_at: string
  roles?: Role
}

export interface PpmSchedule {
  id: string
  asset_id: string
  title: string
  frequency: string | null
  interval_days: number | null
  next_due: string | null
  priority: Priority
  is_active: boolean
  created_at: string
  assets?: Asset
}

export interface ChecklistItem {
  id: string
  work_order_id: string
  description: string
  result: ChecklistResult
  remarks: string | null
  requires_photo: boolean
  photo_urls: string[]
  sort_order: number
  created_at: string
}

export interface WorkOrder {
  id: string
  property_id: string | null
  schedule_id: string | null
  engineer_id: string | null
  requested_by_id: string | null
  /** The tenant company the request belongs to (set server-side); null for staff-only work orders. */
  company_id?: string | null
  floor_id?: string | null
  /** The unit the request is for (032); its floor is floor_id. */
  unit_id?: string | null
  wo_number: string
  type: WorkOrderType
  status: WorkOrderStatus
  scheduled_date: string | null
  completed_date: string | null
  notes: string | null
  tenant_name: string | null
  tenant_email: string | null
  priority: Priority | null
  /** SHA-256 of the emailed sign-off link token (migration 024); the raw token is never stored. */
  sign_off_token_hash?: string | null
  sign_off_expires_at: string | null
  signed_at: string | null
  signed_by_name: string | null
  signed_by_ip: string | null
  signed_by_device: string | null
  signature_data: string | null
  rejection_reason: string | null
  pdf_url: string | null
  // Workflow v2 fields
  report_id: string | null
  /** SHA-256 of the emailed cost approval link token (migration 024). */
  costing_token_hash?: string | null
  costing_token_expires_at: string | null
  costing_approved_at: string | null
  costing_approved_by_name: string | null
  costing_approval_signature: string | null
  head_engineer_id: string | null
  head_engineer_verified_at: string | null
  head_engineer_notes: string | null
  due_date: string | null
  assignment_instructions: string | null
  hours_logged: number | null
  rating: number | null
  rating_comment: string | null
  // Waived order fields
  is_cost_waived: boolean
  cost_waived_at: string | null
  cost_waived_by_name: string | null
  cost_waived_reason: string | null
  // Execution / cancellation fields
  execution_mode: ExecutionMode
  contractor_name: string | null
  contractor_contact: string | null
  contractor_notes: string | null
  cancelled_at: string | null
  cancelled_by_name: string | null
  cancellation_reason: string | null
  cancelled_stage: 'submission' | 'inspection' | 'costing' | null
  audit_report_url: string | null
  // Audit fields
  original_wo_number: string | null
  // Monday Tenant 360 sync fields
  monday_item_id: string | null
  monday_item_url: string | null
  monday_synced_at: string | null
  monday_sync_status: 'pending' | 'synced' | 'failed' | 'skipped'
  monday_sync_error: string | null
  monday_file_assets: Record<string, { assetId: string; name: string; url: string; uploadedAt: string }>
  created_at: string
  updated_at: string
  engineers?: Engineer | null
  ppm_schedules?: (PpmSchedule & { assets?: Asset & { buildings?: Building & { sites?: Site } } }) | null
  checklist_items?: ChecklistItem[]
}

export interface InventoryItem {
  id: string
  property_id: string | null
  part_name: string
  part_number: string | null
  category: string | null
  qty_on_hand: number
  reorder_level: number
  supplier: string | null
  created_at: string
}

export interface AuditLog {
  id: string
  property_id: string | null
  user_id: string | null
  action: string
  entity_type: string | null
  entity_id: string | null
  metadata: Record<string, unknown>
  ip_address: string | null
  created_at: string
}

// ── Workflow v2 types ──────────────────────────────────────────

export interface WorkOrderReport {
  id: string
  work_order_id: string | null
  fault_description: string
  location_notes: string | null
  reported_by_name: string
  reported_by_contact: string | null
  tenant_lessee: string | null
  urgency: Priority | null
  photo_urls: string[]
  inspection_notes: string | null
  root_cause: string | null
  scope_of_work: string | null
  inspection_photo_urls: string[]
  inspected_by_id: string | null
  inspected_at: string | null
  created_at: string
}

export type ProvidedBy = 'engineering' | 'tenant' | 'contractor'

export interface CostingLineItem {
  description: string
  qty: number
  unit_cost: number
  /** Unit of measure, e.g. "pcs", "m". */
  unit?: string
  /** Who supplies the item; missing on older estimates, which are treated as engineering. */
  provided_by?: ProvidedBy
}

export interface WorkOrderCosting {
  id: string
  work_order_id: string
  labour_hours: number
  labour_rate: number
  labour_total: number
  materials_total: number
  subcontractor_total: number
  grand_total: number
  line_items: CostingLineItem[]
  notes: string | null
  submitted_by_id: string | null
  submitted_at: string
  created_at: string
}

export interface WorkOrderCompletionEvidence {
  id: string
  work_order_id: string
  work_description: string
  completion_photo_urls: string[]
  supporting_doc_urls: string[]
  submitted_by_id: string | null
  submitted_at: string
  created_at: string
}

export interface ServiceRating {
  id: string
  work_order_id: string
  rated_engineer_id: string | null
  rating: number
  comment: string | null
  submitted_by_name: string | null
  rated_at: string
}

export interface WorkOrderEvent {
  id: string
  work_order_id: string
  event_type: string
  step: string
  actor_name: string | null
  actor_email: string | null
  actor_role: string | null
  decision: string | null
  reason: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export interface ApprovalTrailEntry {
  id: string
  work_order_id: string
  stage: 'costing_approval' | 'sign_off' | 'final_verification'
  actor_name: string
  actor_role: 'tenant' | 'engineer' | 'head_engineer'
  decision: 'approved' | 'rejected'
  reason: string | null
  signature_data: string | null
  ip_address: string | null
  created_at: string
}
