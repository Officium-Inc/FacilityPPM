import { describe, expect, it } from 'vitest'
import {
  companySetupStatus,
  isCompleteContact,
  needsCompanySetup,
  normalizeTin,
  parseCompanyProfileInput,
  parseContactInput,
  parseContactList,
  toContactInput,
  toProfileInput,
  type CompanyContact,
  type CompanyProfileFields,
} from '@/lib/company-profile'
import { describeAuditEntry } from '@/lib/provider/audit-labels'

const COMPLETE_PROFILE: CompanyProfileFields = {
  name: 'Acme',
  legal_name: 'Acme Philippines, Inc.',
  business_type: 'corporation',
  industry: 'IT services',
  business_address: '25/F Example Tower, BGC, Taguig',
  main_phone: '(02) 8123 4567',
  fax: null,
  tin: '123-456-789-000',
  company_email: 'office@acme.ph',
  website: 'acme.ph',
  other_info: null,
  contact_name: 'Ana Santos',
  contact_email: 'ana@acme.ph',
  contact_phone: '+63 917 123 4567',
}

const REPRESENTATIVE: CompanyContact = {
  kind: 'representative',
  full_name: 'Ben Cruz',
  job_title: 'Office Manager',
  email: 'ben@acme.ph',
  phone: '0917 765 4321',
  relationship: null,
  sort_order: 0,
}

const EMERGENCY: CompanyContact = {
  kind: 'emergency',
  full_name: 'Carla Reyes',
  job_title: null,
  email: null,
  phone: '0918 111 2222',
  relationship: 'Facilities officer',
  sort_order: 0,
}

describe('normalizeTin', () => {
  it('formats 9, 12 and 14 digits', () => {
    expect(normalizeTin('123456789')).toBe('123-456-789')
    expect(normalizeTin('123 456 789 000')).toBe('123-456-789-000')
    expect(normalizeTin('123-456-789-00000')).toBe('123-456-789-00000')
  })

  it('treats empty values as no TIN', () => {
    expect(normalizeTin('')).toBeNull()
    expect(normalizeTin('   ')).toBeNull()
    expect(normalizeTin(null)).toBeNull()
  })

  it('rejects wrong lengths and letters', () => {
    expect(normalizeTin('12345678')).toBe('invalid')
    expect(normalizeTin('1234567890')).toBe('invalid')
    expect(normalizeTin('123456789000000')).toBe('invalid')
    expect(normalizeTin('123-ABC-789')).toBe('invalid')
  })
})

describe('parseCompanyProfileInput', () => {
  it('maps camelCase input to columns and normalizes values', () => {
    const result = parseCompanyProfileInput(
      { name: '  Acme  ', tin: '123456789000', companyEmail: 'Office@ACME.ph', businessType: 'corporation', contactName: 'Ana   Santos' },
      { partial: true }
    )
    expect(result).toEqual({
      fields: {
        name: 'Acme',
        tin: '123-456-789-000',
        company_email: 'office@acme.ph',
        business_type: 'corporation',
        contact_name: 'Ana Santos',
      },
    })
  })

  it('returns only the keys present when partial, and every field otherwise', () => {
    const partial = parseCompanyProfileInput({ fax: '' }, { partial: true })
    expect(partial).toEqual({ fields: { fax: null } })
    const full = parseCompanyProfileInput({ name: 'Acme' }, { partial: false })
    expect('fields' in full && Object.keys(full.fields)).toHaveLength(14)
    expect('fields' in full && full.fields.legal_name).toBeNull()
  })

  it('keeps line breaks in the address', () => {
    const result = parseCompanyProfileInput({ businessAddress: '  25/F Tower\nBGC  ' }, { partial: true })
    expect(result).toEqual({ fields: { business_address: '25/F Tower\nBGC' } })
  })

  it('requires a name', () => {
    expect(parseCompanyProfileInput({ name: ' ' }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({}, { partial: false })).toHaveProperty('error')
  })

  it('rejects invalid values', () => {
    expect(parseCompanyProfileInput({ businessType: 'llc' }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({ tin: '12-34' }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({ companyEmail: 'not-an-email' }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({ mainPhone: 'call me' }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({ website: 'acme .ph' }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({ name: 'x'.repeat(121) }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput({ industry: 42 }, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput(null, { partial: true })).toHaveProperty('error')
    expect(parseCompanyProfileInput([], { partial: true })).toHaveProperty('error')
  })

  it('ignores unknown keys', () => {
    expect(parseCompanyProfileInput({ name: 'Acme', setup_completed_at: '2026-01-01', property_id: 'x' }, { partial: true })).toEqual({
      fields: { name: 'Acme' },
    })
  })
})

describe('parseContactInput', () => {
  it('requires position, email and phone for a representative', () => {
    expect(parseContactInput({ kind: 'representative', fullName: 'Ben', email: 'b@x.ph', phone: '0917 000 1111' })).toEqual({
      error: 'Enter the representative’s position.',
    })
    expect(parseContactInput({ kind: 'representative', fullName: 'Ben', jobTitle: 'Manager', phone: '0917 000 1111' })).toHaveProperty('error')
    expect(parseContactInput({ kind: 'representative', fullName: 'Ben', jobTitle: 'Manager', email: 'b@x.ph' })).toHaveProperty('error')
    expect(
      parseContactInput({ kind: 'representative', fullName: ' Ben  Cruz ', jobTitle: 'Manager', email: 'B@X.ph', phone: '0917 000 1111' })
    ).toEqual({
      contact: { kind: 'representative', full_name: 'Ben Cruz', job_title: 'Manager', email: 'b@x.ph', phone: '0917 000 1111', relationship: null },
    })
  })

  it('requires a name and phone for an emergency contact', () => {
    expect(parseContactInput({ kind: 'emergency', fullName: 'Carla' })).toHaveProperty('error')
    expect(parseContactInput({ kind: 'emergency', phone: '0918 111 2222' })).toHaveProperty('error')
    expect(parseContactInput({ kind: 'emergency', fullName: 'Carla', phone: '0918 111 2222' })).toHaveProperty('contact')
  })

  it('uses the kind given by the route over the body', () => {
    const result = parseContactInput({ kind: 'representative', fullName: 'Carla', phone: '0918 111 2222' }, 'emergency')
    expect('contact' in result && result.contact.kind).toBe('emergency')
  })

  it('rejects unknown kinds and invalid emails', () => {
    expect(parseContactInput({ kind: 'owner', fullName: 'X', phone: '0918 111 2222' })).toHaveProperty('error')
    expect(parseContactInput({ kind: 'emergency', fullName: 'X', phone: '0918 111 2222', email: 'nope' })).toHaveProperty('error')
  })
})

describe('parseContactList', () => {
  it('orders contacts per kind', () => {
    const result = parseContactList([
      { kind: 'representative', fullName: 'A', jobTitle: 'CEO', email: 'a@x.ph', phone: '0917 000 0001' },
      { kind: 'emergency', fullName: 'B', phone: '0917 000 0002' },
      { kind: 'representative', fullName: 'C', jobTitle: 'COO', email: 'c@x.ph', phone: '0917 000 0003' },
    ])
    expect('contacts' in result && result.contacts.map((contact) => [contact.full_name, contact.sort_order])).toEqual([
      ['A', 0],
      ['B', 0],
      ['C', 1],
    ])
  })

  it('enforces the limits per kind', () => {
    const emergency = Array.from({ length: 6 }, (_, index) => ({ kind: 'emergency', fullName: `E${index}`, phone: '0917 000 0000' }))
    expect(parseContactList(emergency)).toHaveProperty('error')
  })

  it('rejects a non-list and invalid entries', () => {
    expect(parseContactList({})).toHaveProperty('error')
    expect(parseContactList([{ kind: 'emergency', fullName: 'E' }])).toHaveProperty('error')
  })
})

describe('companySetupStatus and needsCompanySetup', () => {
  it('is complete with every required field and both contact kinds', () => {
    expect(companySetupStatus(COMPLETE_PROFILE, [REPRESENTATIVE, EMERGENCY])).toEqual({ complete: true, missing: [] })
  })

  it('lists what is missing', () => {
    const status = companySetupStatus({ ...COMPLETE_PROFILE, tin: null, contact_phone: '' }, [EMERGENCY])
    expect(status.complete).toBe(false)
    expect(status.missing).toEqual(['TIN', 'Primary contact phone', 'Authorized representative'])
  })

  it('does not count incomplete contacts', () => {
    expect(isCompleteContact({ ...REPRESENTATIVE, email: null })).toBe(false)
    expect(isCompleteContact({ ...EMERGENCY, phone: '' })).toBe(false)
    expect(companySetupStatus(COMPLETE_PROFILE, [{ ...REPRESENTATIVE, job_title: null }, EMERGENCY]).missing).toEqual([
      'Authorized representative',
    ])
  })

  it('asks tenants for the setup only while it is incomplete and was never completed', () => {
    const incomplete = { ...COMPLETE_PROFILE, legal_name: null }
    expect(needsCompanySetup({ ...incomplete, setup_completed_at: null }, [REPRESENTATIVE, EMERGENCY])).toBe(true)
    expect(needsCompanySetup({ ...incomplete, setup_completed_at: '2026-12-01T00:00:00Z' }, [REPRESENTATIVE, EMERGENCY])).toBe(false)
    expect(needsCompanySetup({ ...COMPLETE_PROFILE, setup_completed_at: null }, [REPRESENTATIVE, EMERGENCY])).toBe(false)
    expect(needsCompanySetup({ name: 'New company' }, [])).toBe(true)
  })
})

describe('form values', () => {
  it('round-trips the profile through the form values and the parser', () => {
    const values = toProfileInput(COMPLETE_PROFILE)
    expect(values.legalName).toBe('Acme Philippines, Inc.')
    expect(values.fax).toBe('')
    const parsed = parseCompanyProfileInput(values, { partial: false })
    expect(parsed).toEqual({ fields: COMPLETE_PROFILE })
  })

  it('turns a contact into form values', () => {
    expect(toContactInput(EMERGENCY)).toEqual({
      id: undefined,
      kind: 'emergency',
      fullName: 'Carla Reyes',
      jobTitle: '',
      email: '',
      phone: '0918 111 2222',
      relationship: 'Facilities officer',
    })
  })
})

describe('company audit labels', () => {
  it('describes company changes', () => {
    expect(describeAuditEntry({ action: 'company.created', metadata: { name: 'Acme' } })).toBe('Tenant company "Acme" added')
    expect(describeAuditEntry({ action: 'company.updated', metadata: { name: 'Acme', changed: ['tin', 'contact_name'] } })).toBe(
      'Company profile of "Acme" updated: TIN, primary contact'
    )
    expect(describeAuditEntry({ action: 'company.contact_added', metadata: { name: 'Acme', contact_name: 'Carla', kind: 'emergency' } })).toBe(
      'Emergency contact Carla added to "Acme"'
    )
    expect(describeAuditEntry({ action: 'company.setup_completed', metadata: { name: 'Acme' } })).toBe(
      '"Acme" completed its company profile (first-time setup)'
    )
  })
})
