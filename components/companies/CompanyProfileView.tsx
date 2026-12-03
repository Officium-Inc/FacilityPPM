import { AlertCircle, CheckCircle2, Mail, Phone, ShieldAlert, UserCheck } from 'lucide-react'
import { businessTypeLabel, type CompanyContact } from '@/lib/company-profile'
import type { TenantCompany } from '@/types'
import { cn } from '@/lib/utils'

/** Read-only company profile pieces, shared by the Admin Portal company page and the tenant's My Company page. */

export function SetupStatusBadge({ complete, missingCount }: { complete: boolean; missingCount?: number }) {
  return complete ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-700">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Profile complete
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
      <AlertCircle className="h-3 w-3" aria-hidden="true" /> Setup incomplete{missingCount ? ` · ${missingCount} missing` : ''}
    </span>
  )
}

function Item({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn(wide && 'sm:col-span-2')}>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line break-words text-sm text-gray-900">{value || <span className="text-gray-400">—</span>}</dd>
    </div>
  )
}

export function CompanyDetailsList({ company }: { company: TenantCompany }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
      <Item label="Company name" value={company.name} />
      <Item label="Registered name" value={company.legal_name} />
      <Item label="Business type" value={businessTypeLabel(company.business_type)} />
      <Item label="Industry" value={company.industry} />
      <Item label="TIN" value={company.tin} />
      <Item label="Main phone" value={company.main_phone} />
      <Item label="Fax" value={company.fax} />
      <Item label="Company email" value={company.company_email} />
      <Item label="Website" value={company.website} />
      <Item label="Business address" value={company.business_address} wide />
      {company.other_info && <Item label="Other information" value={company.other_info} wide />}
    </dl>
  )
}

export function PrimaryContact({ company }: { company: TenantCompany }) {
  if (!company.contact_name && !company.contact_email && !company.contact_phone) {
    return <p className="text-sm text-gray-500">No primary contact on file.</p>
  }
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium text-gray-900">{company.contact_name ?? '—'}</p>
      {company.contact_email && (
        <p className="flex items-center gap-2 break-all text-gray-600">
          <Mail className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" /> {company.contact_email}
        </p>
      )}
      {company.contact_phone && (
        <p className="flex items-center gap-2 text-gray-600">
          <Phone className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" /> {company.contact_phone}
        </p>
      )}
    </div>
  )
}

/** One contact as a compact card; `actions` holds edit/remove buttons on the admin page. */
export function ContactCard({ contact, actions }: { contact: CompanyContact; actions?: React.ReactNode }) {
  const Icon = contact.kind === 'representative' ? UserCheck : ShieldAlert
  const subtitle = contact.kind === 'representative' ? contact.job_title : contact.relationship
  return (
    <li className="flex items-start justify-between gap-3 rounded-lg border border-gray-100 bg-gray-50/60 px-4 py-3">
      <div className="flex min-w-0 gap-3">
        <Icon
          className={cn('mt-0.5 h-4 w-4 shrink-0', contact.kind === 'representative' ? 'text-green-700' : 'text-red-600')}
          aria-hidden="true"
        />
        <div className="min-w-0 text-sm">
          <p className="font-medium text-gray-900">{contact.full_name}</p>
          {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
            {contact.email && <span className="break-all">{contact.email}</span>}
            {contact.phone && <span>{contact.phone}</span>}
          </div>
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </li>
  )
}
