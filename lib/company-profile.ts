/**
 * Tenant company profile rules (D34): fields, validation and when a company's profile is complete. Pure and
 * client-safe: the admin forms, the tenant first-time setup and the API routes share it. The limits match the
 * CHECK constraints of supabase/migrations/029_company_profile.sql.
 */

export const BUSINESS_TYPES = [
  { value: 'corporation', label: 'Corporation' },
  { value: 'partnership', label: 'Partnership' },
  { value: 'sole_proprietorship', label: 'Sole proprietorship' },
  { value: 'cooperative', label: 'Cooperative' },
  { value: 'government', label: 'Government office' },
  { value: 'non_profit', label: 'Non-profit / foundation' },
  { value: 'branch_office', label: 'Branch / representative office' },
  { value: 'other', label: 'Other' },
] as const

export type BusinessType = (typeof BUSINESS_TYPES)[number]['value']

export function isBusinessType(value: unknown): value is BusinessType {
  return BUSINESS_TYPES.some((type) => type.value === value)
}

export function businessTypeLabel(value: string | null | undefined) {
  return BUSINESS_TYPES.find((type) => type.value === value)?.label ?? null
}

export type ContactKind = 'representative' | 'emergency'

export const CONTACT_KIND_LABELS: Record<ContactKind, string> = {
  representative: 'Authorized representative',
  emergency: 'Emergency contact',
}

/** At most this many contacts of each kind per company. */
export const MAX_CONTACTS: Record<ContactKind, number> = { representative: 10, emergency: 5 }

/** The editable profile columns of `tenant_companies`. */
export interface CompanyProfileFields {
  name: string
  legal_name: string | null
  business_type: string | null
  industry: string | null
  business_address: string | null
  main_phone: string | null
  fax: string | null
  tin: string | null
  company_email: string | null
  website: string | null
  other_info: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
}

/** A company with its setup state, as stored. */
export interface CompanyProfileRecord extends Partial<CompanyProfileFields> {
  name: string
  setup_completed_at?: string | null
}

export interface CompanyContact {
  id?: string
  kind: ContactKind
  full_name: string
  job_title: string | null
  email: string | null
  phone: string | null
  relationship: string | null
  sort_order: number
}

/** The request body's field names (camelCase) for each profile column. */
export const PROFILE_INPUT_KEYS = {
  name: 'name',
  legalName: 'legal_name',
  businessType: 'business_type',
  industry: 'industry',
  businessAddress: 'business_address',
  mainPhone: 'main_phone',
  fax: 'fax',
  tin: 'tin',
  companyEmail: 'company_email',
  website: 'website',
  otherInfo: 'other_info',
  contactName: 'contact_name',
  contactEmail: 'contact_email',
  contactPhone: 'contact_phone',
} as const satisfies Record<string, keyof CompanyProfileFields>

export type CompanyProfileInput = Partial<Record<keyof typeof PROFILE_INPUT_KEYS, string | null>>

/** The profile as form values (camelCase keys, empty strings for missing values). */
export type ProfileFormValues = Record<keyof typeof PROFILE_INPUT_KEYS, string>

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

type Column = keyof CompanyProfileFields

interface FieldRule {
  label: string
  max: number
  min?: number
  kind?: 'email' | 'phone' | 'tin' | 'businessType' | 'website'
}

const RULES: Record<Column, FieldRule> = {
  name: { label: 'Company name', max: 120, min: 1 },
  legal_name: { label: 'Registered name', max: 200 },
  business_type: { label: 'Business type', max: 40, kind: 'businessType' },
  industry: { label: 'Industry', max: 120 },
  business_address: { label: 'Business address', max: 400 },
  main_phone: { label: 'Main phone', max: 40, kind: 'phone' },
  fax: { label: 'Fax', max: 40 },
  tin: { label: 'TIN', max: 20, kind: 'tin' },
  company_email: { label: 'Company email', max: 254, kind: 'email' },
  website: { label: 'Website', max: 200, kind: 'website' },
  other_info: { label: 'Other information', max: 2000 },
  contact_name: { label: 'Primary contact name', max: 120 },
  contact_email: { label: 'Primary contact email', max: 254, kind: 'email' },
  contact_phone: { label: 'Primary contact phone', max: 40, kind: 'phone' },
}

/**
 * Normalizes a TIN to `123-456-789` or `123-456-789-000` (branch code of 3 to 5 digits). Returns null for an
 * empty value and 'invalid' for anything else.
 */
export function normalizeTin(value: string | null | undefined): string | null | 'invalid' {
  const raw = value?.trim() ?? ''
  if (!raw) return null
  if (!/^[0-9\s-]+$/.test(raw)) return 'invalid'
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 9 || digits.length === 10 || digits.length === 11 || digits.length > 14) return 'invalid'
  const base = `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 9)}`
  return digits.length === 9 ? base : `${base}-${digits.slice(9)}`
}

function isPhone(value: string) {
  return /^[0-9+()\-.\s/]+$/.test(value) && /\d{3,}/.test(value.replace(/\D/g, '')) && value.length >= 3
}

/** Cleans one profile value; returns the stored value or an error message. */
function cleanValue(column: Column, input: unknown): { value: string | null } | { error: string } {
  const rule = RULES[column]
  if (input !== null && input !== undefined && typeof input !== 'string') return { error: `${rule.label} is not valid.` }
  // Multi-line fields keep their line breaks; single-line fields collapse runs of whitespace
  const multiline = column === 'other_info' || column === 'business_address'
  let value = multiline ? (input ?? '').trim() : (input ?? '').trim().replace(/\s+/g, ' ')

  if (!value) {
    if (rule.min) return { error: `${rule.label} is required.` }
    return { value: null }
  }
  if (value.length > rule.max) return { error: `${rule.label} must be at most ${rule.max} characters.` }

  switch (rule.kind) {
    case 'email':
      value = value.toLowerCase()
      if (!EMAIL_PATTERN.test(value)) return { error: `Enter a valid ${rule.label.toLowerCase()}.` }
      break
    case 'phone':
      if (!isPhone(value)) return { error: `Enter a valid ${rule.label.toLowerCase()}.` }
      break
    case 'tin': {
      const tin = normalizeTin(value)
      if (tin === 'invalid') return { error: 'Enter the TIN as 9 digits, plus the branch code if any (e.g. 123-456-789-000).' }
      value = tin ?? ''
      break
    }
    case 'businessType':
      if (!isBusinessType(value)) return { error: 'Select a business type.' }
      break
    case 'website':
      if (/\s/.test(value)) return { error: 'Enter a valid website.' }
      break
  }
  return { value: value || null }
}

/**
 * Validates profile fields from a request body (camelCase keys). With `partial` only the keys present are
 * returned (PATCH); otherwise every field is returned and missing ones become null (the tenant setup).
 */
export function parseCompanyProfileInput(
  body: unknown,
  { partial }: { partial: boolean }
): { fields: Partial<CompanyProfileFields> } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid request.' }
  const input = body as Record<string, unknown>
  const fields: Partial<Record<Column, string | null>> = {}

  for (const [key, column] of Object.entries(PROFILE_INPUT_KEYS) as Array<[keyof typeof PROFILE_INPUT_KEYS, Column]>) {
    const present = Object.prototype.hasOwnProperty.call(input, key)
    if (partial && !present) continue
    const result = cleanValue(column, input[key])
    if ('error' in result) return { error: result.error }
    fields[column] = result.value
  }
  if (!partial && !fields.name) return { error: 'Company name is required.' }
  if (partial && 'name' in fields && !fields.name) return { error: 'Company name is required.' }
  return { fields: fields as Partial<CompanyProfileFields> }
}

/** Validates one contact from a request body (camelCase keys); `kind` may come from the route instead. */
export function parseContactInput(
  body: unknown,
  kindOverride?: ContactKind
): { contact: Omit<CompanyContact, 'id' | 'sort_order'> } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Invalid contact.' }
  const input = body as Record<string, unknown>
  const kind = kindOverride ?? input.kind
  if (kind !== 'representative' && kind !== 'emergency') return { error: 'Choose the contact type.' }

  type ContactColumn = 'full_name' | 'job_title' | 'email' | 'phone' | 'relationship'
  const fields: Array<[ContactColumn, unknown, string, number]> = [
    ['full_name', input.fullName, 'Name', 120],
    ['job_title', input.jobTitle, 'Position', 120],
    ['email', input.email, 'Email', 254],
    ['phone', input.phone, 'Phone', 40],
    ['relationship', input.relationship, 'Relationship', 80],
  ]
  const values: Record<ContactColumn, string | null> = { full_name: null, job_title: null, email: null, phone: null, relationship: null }
  for (const [column, value, label, max] of fields) {
    if (value !== null && value !== undefined && typeof value !== 'string') return { error: `${label} is not valid.` }
    const cleaned = (value ?? '').trim().replace(/\s+/g, ' ')
    if (cleaned.length > max) return { error: `${label} must be at most ${max} characters.` }
    values[column] = cleaned || null
  }
  if (values.email) values.email = values.email.toLowerCase()

  if (!values.full_name) return { error: 'Enter the contact’s name.' }
  if (values.email && !EMAIL_PATTERN.test(values.email)) return { error: 'Enter a valid email for the contact.' }
  if (values.phone && !isPhone(values.phone)) return { error: 'Enter a valid phone number for the contact.' }
  if (kind === 'representative') {
    if (!values.job_title) return { error: 'Enter the representative’s position.' }
    if (!values.email) return { error: 'Enter the representative’s email.' }
    if (!values.phone) return { error: 'Enter the representative’s phone number.' }
  } else if (!values.phone) {
    return { error: 'Enter the emergency contact’s phone number.' }
  }

  return { contact: { kind, ...values, full_name: values.full_name } }
}

/** Validates the full contact list of the tenant setup (kinds, limits, order). */
export function parseContactList(value: unknown): { contacts: CompanyContact[] } | { error: string } {
  if (!Array.isArray(value)) return { error: 'Add the company’s contacts.' }
  const contacts: CompanyContact[] = []
  const counts: Record<ContactKind, number> = { representative: 0, emergency: 0 }
  for (const item of value) {
    const parsed = parseContactInput(item)
    if ('error' in parsed) return { error: parsed.error }
    const { kind } = parsed.contact
    counts[kind] += 1
    if (counts[kind] > MAX_CONTACTS[kind]) {
      return { error: `Add at most ${MAX_CONTACTS[kind]} ${kind === 'representative' ? 'representatives' : 'emergency contacts'}.` }
    }
    contacts.push({ ...parsed.contact, sort_order: counts[kind] - 1 })
  }
  return { contacts }
}

/** Whether a contact has everything its kind needs (counts toward a complete profile). */
export function isCompleteContact(contact: Pick<CompanyContact, 'kind' | 'full_name' | 'job_title' | 'email' | 'phone'>) {
  if (!contact.full_name?.trim() || !contact.phone?.trim()) return false
  if (contact.kind === 'representative') return Boolean(contact.job_title?.trim() && contact.email?.trim())
  return true
}

/** Required profile fields, in the order the setup asks for them. */
export const REQUIRED_PROFILE_FIELDS: ReadonlyArray<{ column: Column; label: string }> = [
  { column: 'name', label: 'Company name' },
  { column: 'legal_name', label: 'Registered name' },
  { column: 'business_type', label: 'Business type' },
  { column: 'business_address', label: 'Business address' },
  { column: 'main_phone', label: 'Main phone' },
  { column: 'tin', label: 'TIN' },
  { column: 'contact_name', label: 'Primary contact name' },
  { column: 'contact_email', label: 'Primary contact email' },
  { column: 'contact_phone', label: 'Primary contact phone' },
]

export interface CompanySetupStatus {
  complete: boolean
  /** Labels of what is still missing. */
  missing: string[]
}

/** Whether a company profile has everything the setup requires (D34). */
export function companySetupStatus(
  company: Partial<CompanyProfileFields>,
  contacts: ReadonlyArray<Pick<CompanyContact, 'kind' | 'full_name' | 'job_title' | 'email' | 'phone'>>
): CompanySetupStatus {
  const missing = REQUIRED_PROFILE_FIELDS.filter(({ column }) => !company[column]?.toString().trim()).map(({ label }) => label)
  if (!contacts.some((contact) => contact.kind === 'representative' && isCompleteContact(contact))) {
    missing.push('Authorized representative')
  }
  if (!contacts.some((contact) => contact.kind === 'emergency' && isCompleteContact(contact))) {
    missing.push('Emergency contact')
  }
  return { complete: missing.length === 0, missing }
}

/**
 * Whether tenant members must complete the company setup before using the Tenant Portal: the profile is
 * incomplete and the setup has never been completed. After the first completion only staff change the profile.
 */
export function needsCompanySetup(
  company: CompanyProfileRecord,
  contacts: ReadonlyArray<Pick<CompanyContact, 'kind' | 'full_name' | 'job_title' | 'email' | 'phone'>>
) {
  return !company.setup_completed_at && !companySetupStatus(company, contacts).complete
}

/** The profile as the camelCase form values the client edits (prefill). */
export function toProfileInput(company: Partial<CompanyProfileFields>): ProfileFormValues {
  const input = {} as ProfileFormValues
  for (const [key, column] of Object.entries(PROFILE_INPUT_KEYS) as Array<[keyof typeof PROFILE_INPUT_KEYS, Column]>) {
    input[key] = (company[column] as string | null | undefined) ?? ''
  }
  return input
}

/** A contact as the camelCase form values the client edits. */
export interface ContactInput {
  id?: string
  kind: ContactKind
  fullName: string
  jobTitle: string
  email: string
  phone: string
  relationship: string
}

export function toContactInput(contact: CompanyContact): ContactInput {
  return {
    id: contact.id,
    kind: contact.kind,
    fullName: contact.full_name,
    jobTitle: contact.job_title ?? '',
    email: contact.email ?? '',
    phone: contact.phone ?? '',
    relationship: contact.relationship ?? '',
  }
}

export function emptyContactInput(kind: ContactKind, prefill: Partial<ContactInput> = {}): ContactInput {
  return { kind, fullName: '', jobTitle: '', email: '', phone: '', relationship: '', ...prefill }
}
