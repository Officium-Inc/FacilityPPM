import type { SupabaseClient, User } from '@supabase/supabase-js'
import { isOrgRole, type OrgRole } from '@/lib/org/roles'
import { repairOrgAdministratorRows } from '@/lib/org/provisioning'
import type { Permissions, Portal } from './catalog'
import { PROPERTY_ROLE_COLUMNS, parsePropertyRole } from './property-role'
import type { SystemRoleKey, WorkType } from './templates'

export interface ProviderActor {
  kind: 'provider'
  userId: string
  email: string | null
  name: string
}

/** An active member of one property, with the property role they hold there (D32). */
export interface MemberActor {
  kind: 'member'
  userId: string
  email: string | null
  name: string
  propertyId: string
  engineerId: string
  roleId: string
  roleName: string
  portal: Portal
  workType: WorkType
  systemKey: SystemRoleKey | null
  /** Holds the locked Administrator role (every staff permission; exempt from escalation rules). */
  isAdministrator: boolean
  /** Effective permissions of the role. */
  permissions: Permissions
  /** Tenant-portal members only, while their company is active (D19). */
  companyId: string | null
}

export type Actor = ProviderActor | MemberActor

/** Why a property refused the user (server logs only; never shown to the user). */
export type RefusalReason =
  | 'no-property'
  | 'lookup-failed'
  | 'not-listed'
  | 'no-member-row'
  | 'other-organization'
  | 'deactivated'
  | 'no-role'
  | 'role-of-other-property'

export type Membership =
  | { status: 'ok'; actor: Actor }
  | { status: 'no-access' | 'deactivated'; reason?: RefusalReason }

export function isProviderUser(user: Pick<User, 'app_metadata'>) {
  return user.app_metadata?.role === 'provider'
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
 * Properties the user was given directly (app_metadata is only writable with the service role). Org Admins
 * reach their organization's properties through `userOrgIds()` instead.
 */
export function userPropertyIds(user: Pick<User, 'app_metadata'>): string[] {
  const ids = user.app_metadata?.property_ids
  if (Array.isArray(ids)) return stringList(ids)
  return user.app_metadata?.property_id ? [user.app_metadata.property_id as string] : []
}

/** Organizations where the user is an Org Admin (D30). */
export function userOrgIds(user: Pick<User, 'app_metadata'>): string[] {
  return stringList(user.app_metadata?.org_ids)
}

export function userOrgSlugs(user: Pick<User, 'app_metadata'>): string[] {
  return stringList(user.app_metadata?.org_slugs)
}

/**
 * Resolves who the user is inside `propertyId`: a provider, or an active member with a property role.
 * The property must be in the user's `property_ids`, or belong to one of the user's organizations
 * (`org_ids`); that is necessary but not sufficient: users without a member row, deactivated members and
 * members without a (valid) property role get no access.
 */
export async function resolveMembership(
  service: SupabaseClient,
  user: User,
  propertyId: string | null | undefined
): Promise<Membership> {
  if (isProviderUser(user)) {
    return {
      status: 'ok',
      actor: { kind: 'provider', userId: user.id, email: user.email ?? null, name: user.email ?? 'Platform Admin' },
    }
  }

  if (!propertyId) return { status: 'no-access', reason: 'no-property' }
  const direct = userPropertyIds(user).includes(propertyId)
  const orgIds = userOrgIds(user)
  if (!direct && orgIds.length === 0) return { status: 'no-access', reason: 'not-listed' }

  // No embed of tenant_companies here: since 029 engineers and tenant_companies are linked twice (company_id and
  // tenant_companies.setup_completed_by), so an unhinted embed fails as ambiguous and every member was refused.
  // The company is read separately below, for tenant-portal members only.
  const loadMemberRow = () => service
    .from('engineers')
    .select(
      `id, full_name, email, is_active, company_id, property:properties(organization_id), property_role:property_roles(${PROPERTY_ROLE_COLUMNS})`
    )
    .eq('user_id', user.id)
    .eq('property_id', propertyId)
    .maybeSingle()

  let { data, error } = await loadMemberRow()
  if (error) {
    // Fail closed, but never silently: a broken query looks exactly like a missing member row
    console.error('[authz] could not load the member row:', error.message)
    return { status: 'no-access', reason: 'lookup-failed' }
  }

  // An Org Admin reaches the property through their organization's Administrator row (D30). When that row is
  // missing or lost its role, repair it (only for an active Org Admin of the property's organization), then read again.
  if (!direct && (!data || (data.is_active !== false && !parsePropertyRole(data.property_role)))) {
    const repair = await repairOrgAdministratorRows(service, user.id, { propertyId })
    if (repair.changed > 0) ({ data, error } = await loadMemberRow())
    if (error) {
      console.error('[authz] could not load the member row:', error.message)
      return { status: 'no-access', reason: 'lookup-failed' }
    }
  }

  if (!data) return { status: 'no-access', reason: 'no-member-row' }
  if (!direct) {
    const propertyRow = data.property as { organization_id?: string | null } | { organization_id?: string | null }[] | null
    const organizationId = (Array.isArray(propertyRow) ? propertyRow[0] : propertyRow)?.organization_id ?? null
    if (!organizationId || !orgIds.includes(organizationId)) return { status: 'no-access', reason: 'other-organization' }
  }
  if (data.is_active === false) return { status: 'deactivated', reason: 'deactivated' }

  // No role, a role of another property or a malformed one: no access (fail closed)
  const role = parsePropertyRole(data.property_role)
  if (!role) return { status: 'no-access', reason: 'no-role' }
  if (role.propertyId && role.propertyId !== propertyId) return { status: 'no-access', reason: 'role-of-other-property' }

  // Only tenant-portal members belong to a company; a deactivated company counts as not linked (D19)
  let companyId: string | null = null
  const memberCompanyId = (data.company_id as string | null) ?? null
  if (role.portal === 'tenant' && memberCompanyId) {
    const { data: company, error: companyError } = await service
      .from('tenant_companies')
      .select('is_active')
      .eq('id', memberCompanyId)
      .eq('property_id', propertyId)
      .maybeSingle()
    if (companyError) console.error('[authz] could not load the member’s company:', companyError.message)
    if (company?.is_active === true) companyId = memberCompanyId
  }

  return {
    status: 'ok',
    actor: {
      kind: 'member',
      userId: user.id,
      email: (data.email as string | null) || user.email || null,
      name: (data.full_name as string | null) || user.email || 'Unknown',
      propertyId,
      engineerId: data.id as string,
      roleId: role.id,
      roleName: role.name,
      portal: role.portal,
      workType: role.workType,
      systemKey: role.systemKey,
      isAdministrator: role.isLocked,
      permissions: role.permissions,
      companyId,
    },
  }
}

/** An active Org Admin (D30), resolved for one organization. */
export interface OrgActor {
  kind: 'org_member'
  userId: string
  email: string | null
  name: string
  organizationId: string
  memberId: string
  orgRole: OrgRole
}

export type OrgMembership =
  | { status: 'ok'; actor: OrgActor | ProviderActor }
  | { status: 'no-access' | 'deactivated' }

/**
 * Resolves who the user is inside an organization: Platform Admin, or an active Org Admin. The organization
 * must be in the user's `org_ids` and the user must have an active `organization_members` row.
 */
export async function resolveOrgMembership(
  service: SupabaseClient,
  user: User,
  organizationId: string | null | undefined
): Promise<OrgMembership> {
  if (isProviderUser(user)) {
    return {
      status: 'ok',
      actor: { kind: 'provider', userId: user.id, email: user.email ?? null, name: user.email ?? 'Platform Admin' },
    }
  }
  if (!organizationId || !userOrgIds(user).includes(organizationId)) return { status: 'no-access' }

  const { data } = await service
    .from('organization_members')
    .select('id, email, full_name, org_role, is_active')
    .eq('organization_id', organizationId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!data) return { status: 'no-access' }
  if (data.is_active === false) return { status: 'deactivated' }
  if (!isOrgRole(data.org_role)) return { status: 'no-access' }

  return {
    status: 'ok',
    actor: {
      kind: 'org_member',
      userId: user.id,
      email: (data.email as string | null) || user.email || null,
      name: (data.full_name as string | null) || user.email || 'Unknown',
      organizationId,
      memberId: data.id as string,
      orgRole: data.org_role,
    },
  }
}

export async function resolveActor(service: SupabaseClient, user: User, propertyId: string | null | undefined) {
  const membership = await resolveMembership(service, user, propertyId)
  return membership.status === 'ok' ? membership.actor : null
}

/**
 * Actor fields for the work order event log. The stored role is a label snapshot: the role's name for staff
 * (custom names included), `'tenant'` for tenant-portal members (the workflow reads it) and `'provider'` for
 * Platform Admin (labels show "Platform Admin").
 */
export function actorLog(actor: Actor) {
  return {
    actorName: actor.name,
    actorEmail: actor.email,
    actorRole: actorRoleLabel(actor),
  }
}

export function actorRoleLabel(actor: Actor) {
  if (actor.kind === 'provider') return 'provider'
  return actor.portal === 'tenant' ? 'tenant' : actor.roleName
}

/** The member row id of the actor, or null for providers. */
export function actorEngineerId(actor: Actor) {
  return actor.kind === 'member' ? actor.engineerId : null
}
