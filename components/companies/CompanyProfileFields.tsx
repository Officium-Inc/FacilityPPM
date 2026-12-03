'use client'

import { BUSINESS_TYPES, type ContactInput, type ProfileFormValues } from '@/lib/company-profile'
import { cn } from '@/lib/utils'

export type { ProfileFormValues }

export const FORM_INPUT =
  'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500 disabled:bg-gray-50 disabled:text-gray-500'

export function FormField({
  id,
  label,
  required,
  hint,
  className,
  children,
}: {
  id: string
  label: string
  required?: boolean
  hint?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-gray-700">
        {label}
        {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  )
}

interface ProfileFieldsProps {
  idPrefix: string
  values: ProfileFormValues
  onChange: (key: keyof ProfileFormValues, value: string) => void
  /** company: identity, registration and address · contact: the primary contact · all: both. */
  part?: 'company' | 'contact' | 'all'
  /**
   * setup: every field the first-time setup needs is required in the browser too.
   * admin: only the name is required; the others are marked as needed for a complete profile.
   */
  mode: 'setup' | 'admin'
  disabled?: boolean
}

/** The company profile form fields (D34), shared by the admin editor and the tenant first-time setup. */
export default function CompanyProfileFields({ idPrefix, values, onChange, part = 'all', mode, disabled }: ProfileFieldsProps) {
  const id = (key: string) => `${idPrefix}-${key}`
  const req = (setupRequired: boolean) => ({ marked: setupRequired, attr: mode === 'setup' ? setupRequired : false })
  const input = (key: keyof ProfileFormValues, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, setupRequired = false) => (
    <input
      id={id(key)}
      className={FORM_INPUT}
      value={values[key]}
      onChange={(event) => onChange(key, event.target.value)}
      required={key === 'name' || req(setupRequired).attr}
      disabled={disabled}
      {...extra}
    />
  )

  return (
    <div className="space-y-6">
      {(part === 'company' || part === 'all') && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField id={id('name')} label="Company name" required hint="The name used in the Tenant Portal and on requests.">
            {input('name', { maxLength: 120, autoComplete: 'organization' })}
          </FormField>
          <FormField id={id('legalName')} label="Registered name" required={req(true).marked} hint="As registered with SEC / DTI.">
            {input('legalName', { maxLength: 200 }, true)}
          </FormField>
          <FormField id={id('businessType')} label="Business type" required={req(true).marked}>
            <select
              id={id('businessType')}
              className={FORM_INPUT}
              value={values.businessType}
              onChange={(event) => onChange('businessType', event.target.value)}
              required={req(true).attr}
              disabled={disabled}
            >
              <option value="">Select…</option>
              {BUSINESS_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField id={id('industry')} label="Industry" hint="e.g. IT services, retail, food and beverage.">
            {input('industry', { maxLength: 120 })}
          </FormField>
          <FormField id={id('tin')} label="TIN" required={req(true).marked} hint="9 digits, plus the branch code if any.">
            {input('tin', { maxLength: 20, inputMode: 'numeric', placeholder: '123-456-789-000' }, true)}
          </FormField>
          <FormField id={id('mainPhone')} label="Main phone" required={req(true).marked}>
            {input('mainPhone', { maxLength: 40, type: 'tel', autoComplete: 'tel' }, true)}
          </FormField>
          <FormField id={id('fax')} label="Fax">
            {input('fax', { maxLength: 40, type: 'tel' })}
          </FormField>
          <FormField id={id('companyEmail')} label="Company email">
            {input('companyEmail', { maxLength: 254, type: 'email', autoComplete: 'email' })}
          </FormField>
          <FormField id={id('website')} label="Website" className="sm:col-span-2">
            {input('website', { maxLength: 200, placeholder: 'www.example.com' })}
          </FormField>
          <FormField id={id('businessAddress')} label="Business address" required={req(true).marked} className="sm:col-span-2">
            <textarea
              id={id('businessAddress')}
              className={cn(FORM_INPUT, 'resize-y')}
              rows={2}
              maxLength={400}
              value={values.businessAddress}
              onChange={(event) => onChange('businessAddress', event.target.value)}
              required={req(true).attr}
              disabled={disabled}
              autoComplete="street-address"
            />
          </FormField>
          <FormField id={id('otherInfo')} label="Other information" className="sm:col-span-2" hint="Anything else the property management office should know.">
            <textarea
              id={id('otherInfo')}
              className={cn(FORM_INPUT, 'resize-y')}
              rows={2}
              maxLength={2000}
              value={values.otherInfo}
              onChange={(event) => onChange('otherInfo', event.target.value)}
              disabled={disabled}
            />
          </FormField>
        </div>
      )}

      {(part === 'contact' || part === 'all') && (
        <div>
          {part === 'all' && <h4 className="mb-3 text-sm font-semibold text-gray-900">Primary contact</h4>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField id={id('contactName')} label="Name" required={req(true).marked}>
              {input('contactName', { maxLength: 120, autoComplete: 'name' }, true)}
            </FormField>
            <FormField id={id('contactEmail')} label="Email" required={req(true).marked}>
              {input('contactEmail', { maxLength: 254, type: 'email', autoComplete: 'email' }, true)}
            </FormField>
            <FormField id={id('contactPhone')} label="Phone" required={req(true).marked}>
              {input('contactPhone', { maxLength: 40, type: 'tel', autoComplete: 'tel' }, true)}
            </FormField>
          </div>
        </div>
      )}
    </div>
  )
}

/** Fields of one representative or emergency contact. */
export function ContactFields({
  idPrefix,
  value,
  onChange,
  required = true,
  disabled,
}: {
  idPrefix: string
  value: ContactInput
  onChange: (value: ContactInput) => void
  /** Mark and require what the contact's kind needs. */
  required?: boolean
  disabled?: boolean
}) {
  const id = (key: string) => `${idPrefix}-${key}`
  const set = (key: keyof ContactInput) => (event: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: event.target.value })
  const representative = value.kind === 'representative'

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <FormField id={id('fullName')} label="Name" required={required}>
        <input id={id('fullName')} className={FORM_INPUT} value={value.fullName} onChange={set('fullName')} maxLength={120} required={required} disabled={disabled} />
      </FormField>
      {representative ? (
        <FormField id={id('jobTitle')} label="Position" required={required}>
          <input id={id('jobTitle')} className={FORM_INPUT} value={value.jobTitle} onChange={set('jobTitle')} maxLength={120} required={required} disabled={disabled} placeholder="e.g. Office Manager" />
        </FormField>
      ) : (
        <FormField id={id('relationship')} label="Relationship / role">
          <input id={id('relationship')} className={FORM_INPUT} value={value.relationship} onChange={set('relationship')} maxLength={80} disabled={disabled} placeholder="e.g. Facilities officer" />
        </FormField>
      )}
      <FormField id={id('email')} label="Email" required={required && representative}>
        <input id={id('email')} type="email" className={FORM_INPUT} value={value.email} onChange={set('email')} maxLength={254} required={required && representative} disabled={disabled} />
      </FormField>
      <FormField id={id('phone')} label="Phone" required={required}>
        <input id={id('phone')} type="tel" className={FORM_INPUT} value={value.phone} onChange={set('phone')} maxLength={40} required={required} disabled={disabled} />
      </FormField>
    </div>
  )
}
