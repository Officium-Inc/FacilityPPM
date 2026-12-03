'use client'

import { useId, useState } from 'react'
import { Check, LogOut, Plus, Trash2 } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import Modal from '@/components/ui/Modal'
import BusyButton from '@/components/ui/BusyButton'
import CompanyProfileFields, { ContactFields, type ProfileFormValues } from '@/components/companies/CompanyProfileFields'
import {
  BUSINESS_TYPES,
  MAX_CONTACTS,
  emptyContactInput,
  type ContactInput,
  type ContactKind,
} from '@/lib/company-profile'
import { cn } from '@/lib/utils'

interface Props {
  slug: string
  propertyName: string
  /** The company's current profile (what staff entered), as form values. */
  profile: ProfileFormValues
  /** Contacts already on file. */
  contacts: ContactInput[]
  member: { name: string; email: string }
}

const STEPS = ['Company', 'Primary contact', 'Representatives', 'Emergency contact', 'Review'] as const

const PRIMARY = 'rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800'
const SECONDARY = 'rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50'

function initialContacts(contacts: ContactInput[], kind: ContactKind, prefill: Partial<ContactInput>) {
  const existing = contacts.filter((contact) => contact.kind === kind)
  return existing.length > 0 ? existing : [emptyContactInput(kind, prefill)]
}

/**
 * The tenant's mandatory first-time company setup (D34). Shown by the Tenant Portal layout instead of the page
 * while the company profile is incomplete; it cannot be dismissed. Any member of the company may complete it,
 * once; the server checks everything again.
 */
export default function CompanySetupModal({ slug, propertyName, profile: initialProfile, contacts, member }: Props) {
  const router = useProgressRouter()
  const formId = useId()
  const [step, setStep] = useState(0)
  const [profile, setProfile] = useState<ProfileFormValues>(() => ({
    ...initialProfile,
    contactName: initialProfile.contactName || member.name,
    contactEmail: initialProfile.contactEmail || member.email,
  }))
  const [representatives, setRepresentatives] = useState(() =>
    initialContacts(contacts, 'representative', { fullName: member.name, email: member.email })
  )
  const [emergency, setEmergency] = useState(() => initialContacts(contacts, 'emergency', {}))
  const [busy, setBusy] = useState(false)
  const [finished, setFinished] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const last = step === STEPS.length - 1
  const businessType = BUSINESS_TYPES.find((type) => type.value === profile.businessType)?.label ?? '—'

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/tenant/company-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile,
          contacts: [...representatives, ...emergency],
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok || res.status === 409) {
        // Done (or a colleague just finished it): reload the portal without the setup
        setFinished(true)
        router.refresh()
        return
      }
      setError(data.error ?? 'Your company profile could not be saved. Try again.')
    } catch {
      setError('Network error. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  function next(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (last) return void submit()
    setStep((current) => current + 1)
  }

  const contactList = (
    kind: ContactKind,
    list: ContactInput[],
    setList: React.Dispatch<React.SetStateAction<ContactInput[]>>,
    noun: string
  ) => (
    <div className="space-y-4">
      {list.map((contact, index) => (
        <fieldset key={index} className="rounded-xl border border-gray-200 p-4" aria-label={`${noun} ${index + 1}`}>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-900">
              {noun} {list.length > 1 ? index + 1 : ''}
            </p>
            {list.length > 1 && (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                onClick={() => setList((current) => current.filter((_, i) => i !== index))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            )}
          </div>
          <ContactFields
            idPrefix={`${formId}-${kind}-${index}`}
            value={contact}
            onChange={(value) => setList((current) => current.map((item, i) => (i === index ? value : item)))}
            disabled={busy}
          />
        </fieldset>
      ))}
      {list.length < MAX_CONTACTS[kind] && (
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-green-700 hover:text-green-800"
          onClick={() => setList((current) => [...current, emptyContactInput(kind)])}
        >
          <Plus className="h-4 w-4" /> Add another {noun.toLowerCase()}
        </button>
      )}
    </div>
  )

  return (
    <Modal
      open
      onClose={() => undefined}
      dismissible={false}
      closable={false}
      size="lg"
      title="Complete your company profile"
      description={
        <>
          Welcome to {propertyName}. Before you use the Tenant Portal, please complete your company&apos;s details for
          the property management office. This is needed only once for your company: your colleagues will not be asked again.
        </>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <a href="/api/auth/sign-out?next=/login" className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
            <LogOut className="h-4 w-4" /> Sign out
          </a>
          <div className="flex gap-2">
            {step > 0 && !finished && (
              <button type="button" className={SECONDARY} onClick={() => setStep((current) => current - 1)} disabled={busy}>
                Back
              </button>
            )}
            <BusyButton type="submit" form={formId} busy={busy || finished} busyLabel={finished ? 'Opening the portal…' : 'Saving…'} className={PRIMARY}>
              {last ? 'Save and continue' : 'Next'}
            </BusyButton>
          </div>
        </div>
      }
    >
      <ol className="mb-6 flex flex-wrap gap-x-4 gap-y-2" aria-label="Setup steps">
        {STEPS.map((label, index) => (
          <li key={label} className="flex items-center gap-2 text-xs" aria-current={index === step ? 'step' : undefined}>
            <span
              className={cn(
                'flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold',
                index < step && 'border-green-600 bg-green-600 text-white',
                index === step && 'border-green-600 text-green-700',
                index > step && 'border-gray-300 text-gray-400'
              )}
            >
              {index < step ? <Check className="h-3.5 w-3.5" /> : index + 1}
            </span>
            <span className={cn(index === step ? 'font-medium text-gray-900' : 'text-gray-500')}>{label}</span>
          </li>
        ))}
      </ol>

      <form id={formId} onSubmit={next} className="space-y-4">
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}

        {step === 0 && (
          <CompanyProfileFields
            idPrefix={`${formId}-company`}
            values={profile}
            onChange={(key, value) => setProfile((current) => ({ ...current, [key]: value }))}
            part="company"
            mode="setup"
            disabled={busy}
          />
        )}

        {step === 1 && (
          <>
            <p className="text-sm text-gray-600">The person the property management office contacts first about your company.</p>
            <CompanyProfileFields
              idPrefix={`${formId}-contact`}
              values={profile}
              onChange={(key, value) => setProfile((current) => ({ ...current, [key]: value }))}
              part="contact"
              mode="setup"
              disabled={busy}
            />
          </>
        )}

        {step === 2 && (
          <>
            <p className="text-sm text-gray-600">
              People authorized to act for your company, for example to approve work and sign permits. Add at least one.
            </p>
            {contactList('representative', representatives, setRepresentatives, 'Representative')}
          </>
        )}

        {step === 3 && (
          <>
            <p className="text-sm text-gray-600">Who the building should call in an emergency, including outside office hours. Add at least one.</p>
            {contactList('emergency', emergency, setEmergency, 'Emergency contact')}
          </>
        )}

        {step === 4 && (
          <div className="space-y-4 text-sm">
            <p className="text-gray-600">Check your company&apos;s details. After you save, only the property management office can change them.</p>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-xl border border-gray-200 p-4 sm:grid-cols-2">
              {[
                ['Company name', profile.name],
                ['Registered name', profile.legalName],
                ['Business type', businessType],
                ['Industry', profile.industry],
                ['TIN', profile.tin],
                ['Main phone', profile.mainPhone],
                ['Fax', profile.fax],
                ['Company email', profile.companyEmail],
                ['Website', profile.website],
                ['Business address', profile.businessAddress],
                ['Primary contact', [profile.contactName, profile.contactEmail, profile.contactPhone].filter(Boolean).join(' · ')],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs font-medium text-gray-500">{label}</dt>
                  <dd className="whitespace-pre-line break-words text-gray-900">{value || '—'}</dd>
                </div>
              ))}
            </dl>
            {[
              { title: 'Authorized representatives', list: representatives },
              { title: 'Emergency contacts', list: emergency },
            ].map(({ title, list }) => (
              <div key={title}>
                <p className="mb-1 text-xs font-medium text-gray-500">{title}</p>
                <ul className="space-y-1">
                  {list.map((contact, index) => (
                    <li key={index} className="text-gray-900">
                      {contact.fullName}
                      <span className="text-gray-500">
                        {' '}· {[contact.jobTitle || contact.relationship, contact.email, contact.phone].filter(Boolean).join(' · ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="flex justify-end">
              <button type="button" className="text-sm font-medium text-green-700 hover:text-green-800" onClick={() => setStep(0)} disabled={busy}>
                Edit details
              </button>
            </div>
          </div>
        )}
      </form>
    </Modal>
  )
}
