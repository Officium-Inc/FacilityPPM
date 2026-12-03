import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Actor } from '@/lib/authz/actor'
import { companySetupStatus, needsCompanySetup, type CompanyContact } from '@/lib/company-profile'
import type { TenantCompany } from '@/types'

/** Server helpers for tenant company profiles and the first-time setup gate (D34). */

export const COMPANY_CONTACT_COLUMNS = 'id, kind, full_name, job_title, email, phone, relationship, sort_order'

/** Error code of tenant requests refused until the company setup is done (the Tenant Portal shows the setup). */
export const COMPANY_SETUP_REQUIRED = 'company_setup_required'

export interface CompanyProfileData {
  company: TenantCompany
  contacts: CompanyContact[]
}

export function sortContacts(contacts: CompanyContact[]) {
  const order = { representative: 0, emergency: 1 }
  return [...contacts].sort((a, b) => order[a.kind] - order[b.kind] || a.sort_order - b.sort_order)
}

/**
 * The company of `propertyId` with its contacts. Null when the company does not exist, or when the profile
 * could not be read (for example before migration 029): callers then skip the setup gate rather than block.
 */
export async function loadCompanyProfile(
  service: SupabaseClient,
  propertyId: string,
  companyId: string
): Promise<CompanyProfileData | null> {
  const [{ data: company, error: companyError }, { data: contacts, error: contactsError }] = await Promise.all([
    service.from('tenant_companies').select('*').eq('id', companyId).eq('property_id', propertyId).maybeSingle(),
    service
      .from('tenant_company_contacts')
      .select(COMPANY_CONTACT_COLUMNS)
      .eq('company_id', companyId)
      .eq('property_id', propertyId),
  ])
  if (companyError || contactsError) {
    console.error('[company-profile] failed to load the profile:', (companyError ?? contactsError)?.message)
    return null
  }
  if (!company) return null
  return { company: company as TenantCompany, contacts: sortContacts((contacts ?? []) as CompanyContact[]) }
}

/**
 * Marks the setup complete once staff have filled every required field, so the company's tenants never see
 * the first-time setup. Returns whether it changed anything. Never throws.
 */
export async function markSetupCompleteIfReady(service: SupabaseClient, propertyId: string, companyId: string) {
  const profile = await loadCompanyProfile(service, propertyId, companyId)
  if (!profile || profile.company.setup_completed_at) return false
  if (!companySetupStatus(profile.company, profile.contacts).complete) return false
  const { data, error } = await service
    .from('tenant_companies')
    .update({ setup_completed_at: new Date().toISOString(), setup_completed_by: null })
    .eq('id', companyId)
    .eq('property_id', propertyId)
    .is('setup_completed_at', null)
    .select('id')
  if (error) console.error('[company-profile] failed to mark the setup complete:', error.message)
  return Boolean(data?.length)
}

/**
 * The 403 answer for a tenant whose company still has to complete its first-time setup, or null when the
 * request may go on (staff, providers, unlinked tenants and complete companies). Tenant write routes call it
 * after authorizing, so the setup cannot be skipped by calling the API directly.
 */
export async function tenantSetupBlock(service: SupabaseClient, actor: Actor): Promise<NextResponse | null> {
  if (actor.kind !== 'member' || actor.portal !== 'tenant' || !actor.companyId) return null
  const profile = await loadCompanyProfile(service, actor.propertyId, actor.companyId)
  if (!profile || !needsCompanySetup(profile.company, profile.contacts)) return null
  return NextResponse.json(
    { error: 'Complete your company profile in the Tenant Portal first.', code: COMPANY_SETUP_REQUIRED },
    { status: 403 }
  )
}
