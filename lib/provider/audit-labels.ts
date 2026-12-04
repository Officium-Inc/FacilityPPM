import { licenseDateInput } from '@/lib/provider/license'
import { formatPHTDateTime } from '@/lib/utils'

/** Human-readable lines for `audit_log` entries shown in the Provider Dashboard. */

export interface AuditLike {
  action: string
  metadata: Record<string, unknown> | null
}

export const LICENSE_HISTORY_ACTIONS = new Set([
  'property.created',
  'license.updated',
  'account.terminated',
  'account.reactivated',
  'organization.created',
  'organization.terminated',
  'organization.reactivated',
])

const ORG_ROLE_NAMES: Record<string, string> = { owner: 'Owner', admin: 'Org Admin' }

function orgRole(value: unknown) {
  return ORG_ROLE_NAMES[text(value) ?? ''] ?? 'Org Admin'
}

function text(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

function expiry(value: unknown) {
  const date = licenseDateInput(text(value))
  return date ? `until ${date}` : 'no end date'
}

const COMPANY_FIELD_LABELS: Record<string, string> = {
  name: 'name',
  legal_name: 'registered name',
  business_type: 'business type',
  industry: 'industry',
  business_address: 'address',
  main_phone: 'main phone',
  fax: 'fax',
  tin: 'TIN',
  company_email: 'email',
  website: 'website',
  other_info: 'other information',
  contact_name: 'primary contact',
  contact_email: 'primary contact email',
  contact_phone: 'primary contact phone',
}

function companyName(m: Record<string, unknown>) {
  const name = text(m.name)
  return name ? `"${name}"` : 'a tenant company'
}

function title(m: Record<string, unknown>) {
  const value = text(m.title)
  return value ? `"${value}"` : 'an announcement'
}

function contactKind(value: unknown) {
  return value === 'emergency' ? 'Emergency contact' : 'Authorized representative'
}

function licenseLabel(state: unknown) {
  const value = (state ?? {}) as { status?: unknown; expires_at?: unknown }
  return `${text(value.status) ?? 'unknown'} (${expiry(value.expires_at)})`
}

export function describeAuditEntry(entry: AuditLike): string {
  const m = entry.metadata ?? {}
  const email = text(m.email)
  switch (entry.action) {
    case 'property.created':
      if (text(m.organization_name)) {
        return `Property "${text(m.name) ?? ''}" created in ${m.organization_name}${text(m.property_type) ? ` (${m.property_type})` : ''}`
      }
      return `Account created with a ${text(m.license_status) ?? 'trial'} license (${expiry(m.license_expires_at)})${text(m.first_admin_email) ? `; first Administrator ${m.first_admin_email}` : ''}`
    case 'property.type_changed':
      return `Property type changed from ${text(m.from) ?? 'unknown'} to ${text(m.to) ?? 'unknown'}`
    case 'organization.created':
      return `Organization created with a ${text(m.license_status) ?? 'trial'} license (${expiry(m.license_expires_at)})${text(m.owner_email) ? `; first Owner ${m.owner_email}` : ''}`
    case 'organization.renamed':
      return `Organization renamed from "${text(m.from) ?? ''}" to "${text(m.to) ?? ''}"`
    case 'organization.updated':
      return 'Organization profile updated'
    case 'organization.terminated': {
      const properties = Array.isArray(m.property_ids) ? m.property_ids.length : 0
      return `Organization terminated: ${properties} propert${properties === 1 ? 'y' : 'ies'} terminated${m.backfilled ? ' (carried over from the property account)' : ''}${text(m.reason) ? ` — ${m.reason}` : ''}`
    }
    case 'organization.reactivated':
      return `Organization reactivated with a ${text(m.license_status) ?? 'active'} license; ${Number(m.properties_reactivated ?? 0)} propert${Number(m.properties_reactivated ?? 0) === 1 ? 'y' : 'ies'} restored`
    case 'organization.deleted':
      return `Organization "${text(m.name) ?? ''}" deleted`
    case 'org_member.invited':
      return `Invited ${email ?? 'an administrator'} as ${orgRole(m.org_role)}`
    case 'org_member.joined':
      return `${email ?? 'An administrator'} joined as ${orgRole(m.org_role)}`
    case 'org_member.updated': {
      const changes = [
        text(m.org_role) ? `role ${orgRole(m.org_role)}` : null,
        typeof m.is_active === 'boolean' ? (m.is_active ? 'activated' : 'deactivated') : null,
      ].filter(Boolean)
      return `Updated ${email ?? 'an administrator'}${changes.length ? `: ${changes.join(', ')}` : ''}`
    }
    case 'org_member.removed':
      return `Removed ${email ?? 'an administrator'} from the organization`
    case 'org_member.invite_revoked':
      return `Revoked the organization invitation for ${email ?? 'an administrator'}`
    case 'org_member.invite_resent':
      return `Resent the organization invitation to ${email ?? 'an administrator'}`
    case 'license.updated':
      return `License changed from ${licenseLabel(m.from)} to ${licenseLabel(m.to)}`
    case 'property.renamed':
      return `Renamed from "${text(m.from) ?? ''}" to "${text(m.to) ?? ''}"`
    case 'property.report_settings_updated': {
      const changed = Array.isArray(m.changed) ? m.changed.filter((field): field is string => typeof field === 'string') : []
      return `Report settings updated${changed.length ? `: ${changed.join(', ')}` : ''}`
    }
    case 'property.report_logo_updated':
      return m.replaced ? 'Report logo replaced' : 'Report logo added'
    case 'property.report_logo_removed':
      return 'Report logo removed'
    case 'account.terminated': {
      const members = Array.isArray(m.deactivated_member_ids) ? m.deactivated_member_ids.length : 0
      const banned = Array.isArray(m.banned_user_ids) ? m.banned_user_ids.length : 0
      return `Account terminated: ${members} member${members === 1 ? '' : 's'} deactivated, ${banned} sign-in${banned === 1 ? '' : 's'} blocked${text(m.reason) ? ` — ${m.reason}` : ''}`
    }
    case 'account.reactivated':
      return `Account reactivated with a ${text(m.license_status) ?? 'active'} license; ${Number(m.reactivated_members ?? 0)} member(s) restored`
    case 'member.invited':
      return `Invited ${email ?? 'a member'} as ${text(m.role) ?? 'member'}`
    case 'member.added':
      return `Added ${email ?? 'a member'} as ${text(m.role) ?? 'member'}`
    case 'member.updated': {
      const changes = [
        text(m.role) ? `role ${m.role}` : null,
        typeof m.is_active === 'boolean' ? (m.is_active ? 'activated' : 'deactivated') : null,
      ].filter(Boolean)
      return `Updated ${email ?? 'a member'}${changes.length ? `: ${changes.join(', ')}` : ''}`
    }
    case 'member.removed':
      return `Removed ${email ?? 'a member'} from the property`
    case 'member.invite_revoked':
      return `Revoked the invitation for ${email ?? 'a member'}`
    case 'member.invite_resent':
      return `Resent the invitation to ${email ?? 'a member'}`
    case 'work_order.signed':
      return `Work order signed off by ${text(m.signed_by) ?? 'the tenant'}`
    case 'work_order.rejected':
      return `Work order sign-off rejected${text(m.rejection_reason) ? `: ${m.rejection_reason}` : ''}`
    case 'work_order.sign_off_link_sent':
      return 'Sign-off link sent to the tenant'
    case 'support.viewed':
      return 'Platform Admin opened the read-only support view'
    case 'company.created':
      return `Tenant company "${text(m.name) ?? ''}" added`
    case 'company.updated': {
      const changed = Array.isArray(m.changed)
        ? m.changed.filter((field): field is string => typeof field === 'string').map((field) => COMPANY_FIELD_LABELS[field] ?? field.replace(/_/g, ' '))
        : []
      return `Company profile of ${companyName(m)} updated${changed.length ? `: ${changed.join(', ')}` : ''}`
    }
    case 'company.deactivated':
      return `Tenant company ${companyName(m)} deactivated`
    case 'company.reactivated':
      return `Tenant company ${companyName(m)} reactivated`
    case 'company.contact_added':
      return `${contactKind(m.kind)} ${text(m.contact_name) ?? ''} added to ${companyName(m)}`
    case 'company.contact_updated':
      return `${contactKind(m.kind)} ${text(m.contact_name) ?? ''} of ${companyName(m)} updated`
    case 'company.contact_removed':
      return `${contactKind(m.kind)} ${text(m.contact_name) ?? ''} removed from ${companyName(m)}`
    case 'announcement.published':
      return `Announcement ${title(m)} published`
    case 'announcement.scheduled':
      return `Announcement ${title(m)} scheduled${text(m.publish_at) ? ` for ${formatPHTDateTime(text(m.publish_at))}` : ''}`
    case 'announcement.unscheduled':
      return `Announcement ${title(m)} returned to draft`
    case 'announcement.edited':
      return `Announcement ${title(m)} edited after publishing`
    case 'announcement.archived':
      return `Announcement ${title(m)} archived`
    case 'announcement.unarchived':
      return `Announcement ${title(m)} restored`
    case 'announcement.pinned':
      return `Announcement ${title(m)} pinned`
    case 'announcement.unpinned':
      return `Announcement ${title(m)} unpinned`
    case 'announcement.deleted':
      return `Draft announcement ${title(m)} deleted`
    case 'announcement.comment_hidden':
    case 'announcement.comment_removed':
    case 'announcement.comment_shown': {
      const verb = entry.action === 'announcement.comment_hidden' ? 'hidden' : entry.action === 'announcement.comment_removed' ? 'removed' : 'shown again'
      return `Comment by ${text(m.comment_author) ?? 'a tenant'} on ${title(m)} ${verb}${text(m.reason) ? ` — ${m.reason}` : ''}`
    }
    case 'announcement_settings.updated':
      return 'Announcement settings updated'
    case 'company.setup_completed':
      return `${companyName(m)} completed its company profile (first-time setup)`
    case 'company.lease_started':
    case 'company.lease_ended': {
      const units = Array.isArray(m.units) ? m.units.filter((unit): unit is string => typeof unit === 'string') : []
      const where = units.length > 3 ? `${units.slice(0, 3).join(', ')} and ${units.length - 3} more` : units.join(', ') || 'a unit'
      return entry.action === 'company.lease_started' ? `${companyName(m)} leased ${where}` : `Lease of ${where} by ${companyName(m)} ended`
    }
    case 'structure.floors_generated':
      return `${typeof m.count === 'number' ? m.count : 'New'} floors added (${text(m.first) ?? '?'} to ${text(m.last) ?? '?'})`
    case 'structure.units_added': {
      const count = typeof m.count === 'number' ? m.count : 1
      return `${count} unit${count === 1 ? '' : 's'} added${text(m.floor) ? ` on ${m.floor}` : ''}`
    }
    case 'structure.unit_removed':
      return `Unit ${text(m.unit) ?? ''} ${m.retired ? 'retired' : 'removed'}`.replace(/\s+/g, ' ')
    case 'form.approved':
    case 'form.returned':
    case 'form.rejected': {
      const verb = entry.action === 'form.approved' ? 'approved' : entry.action === 'form.returned' ? 'returned for revision' : 'rejected'
      const form = `${text(m.form) ?? 'Form'}${text(m.control_no) ? ` No. ${m.control_no}` : ''}`
      return `${form} ${verb}${text(m.remarks) ? ` — ${m.remarks}` : ''}`
    }
    case 'form_template.created':
      return `Custom form "${text(m.name) ?? 'form'}" created`
    case 'form_template.updated':
      return `Form template "${text(m.name) ?? 'form'}" updated`
    case 'form_template.published':
      return `Form template "${text(m.name) ?? 'form'}" published as version ${typeof m.version === 'number' ? m.version : '?'}`
    case 'form_template.control_number_set':
      return `Next control number of "${text(m.name) ?? 'form'}" set to ${typeof m.next === 'number' || typeof m.next === 'string' ? m.next : '?'}`
    default:
      return entry.action.replace(/[._]/g, ' ')
  }
}
