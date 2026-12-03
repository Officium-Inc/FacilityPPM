import { providedByLabel } from '@/lib/costing'
import { getPriorityOption } from '@/lib/priority'
import type { ReportSettings, ReportSectionVisibility } from '@/lib/report-settings'
import type { Property } from '@/types'

/**
 * The Work Order Request form (service report) as plain data: shared by the loader (lib/work-order-form.ts,
 * server), the web view, the PDF and the Report Settings preview. Pure and client-safe.
 */

export const MIN_COST_ROWS = 4
export const ACKNOWLEDGMENT_ROWS = 3

export interface FormPerson {
  name: string | null
  position: string | null
}

export interface FormCostRow {
  description: string
  qtyUnit: string
  providedBy: string
  unitCost: number | null
  totalCost: number | null
  /** Supplied by the tenant: shown for reference but not charged. */
  excluded: boolean
}

export interface FormAcknowledgment {
  technician: string | null
  date: string | null
  acknowledgedBy: string | null
  signature: string | null
  signedAt: string | null
}

export interface WorkOrderFormData {
  status: string
  corporation: string
  addressLine: string | null
  contactLine: string | null
  /** Stored URL of the property's logo (Report Settings); pages convert it with withFileRouteUrls(). */
  logoUrl: string | null
  title: string
  subtitle: string
  /** Optional sections the property prints (Report Settings). */
  sections: ReportSectionVisibility
  date: string | null
  woNumber: string
  tenantLessee: string | null
  contactPerson: string | null
  contactDetail: string | null
  location: string | null
  startAt: string | null
  completedAt: string | null
  serviceProvider: string
  serviceContact: string | null
  leadTime: string | null
  description: string | null
  photos: string[]
  costRows: FormCostRow[]
  hasExcludedRows: boolean
  estimatedTotal: number | null
  terms: string
  preparedBy: FormPerson
  notedBy: FormPerson
  tenantApproval: { name: string | null; date: string | null; signature: string | null }
  acknowledgments: FormAcknowledgment[]
}

/** A logo ready for the PDF: PNG bytes and the pixel size (lib/work-order-form.ts fetchFormLogo). */
export interface FormLogo {
  data: Buffer
  width: number
  height: number
}

/** Letterhead fields of an organization or property profile. */
export type FormProfile = Partial<Pick<Property, 'name' | 'legal_name' | 'address' | 'city' | 'country' | 'contact_phone'>>

export interface FormLetterhead {
  corporation: string
  addressLine: string | null
  contactLine: string | null
  /** The property's own name (legal name first): the in-house service provider. */
  propertyName: string
}

function present(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function formatProfileAddress(profile: FormProfile | null | undefined): string | null {
  return [profile?.address, profile?.city, profile?.country].map(present).filter(Boolean).join(', ') || null
}

/**
 * The letterhead: the Organization Profile, with the property's Company Profile when the organization has no
 * name, address or phone. The fax comes from the property.
 */
export function buildFormLetterhead(
  property: (FormProfile & { fax?: string | null }) | null | undefined,
  organization: FormProfile | null | undefined
): FormLetterhead {
  const propertyName = present(property?.legal_name) ?? present(property?.name) ?? 'Property'
  const phone = present(organization?.contact_phone) ?? present(property?.contact_phone)
  const fax = present(property?.fax)
  const contactParts = [phone ? `Tel. Nos. ${phone}` : null, fax ? `Fax ${fax}` : null].filter(Boolean)
  return {
    corporation: present(organization?.legal_name) ?? present(organization?.name) ?? propertyName,
    addressLine: formatProfileAddress(organization) ?? formatProfileAddress(property),
    contactLine: contactParts.length > 0 ? contactParts.join('  |  ') : null,
    propertyName,
  }
}

/** Placeholder picture for sample report photos (web preview). */
export const SAMPLE_PHOTO_URL =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="280" height="200" viewBox="0 0 280 200">' +
      '<rect width="280" height="200" fill="#e5e7eb"/>' +
      '<path d="M60 150l50-60 35 40 25-28 50 48z" fill="#9ca3af"/>' +
      '<circle cx="190" cy="65" r="16" fill="#9ca3af"/>' +
      '</svg>'
  )

const SAMPLE_PHOTO_COUNT = 2
const SAMPLE_REPORTED_AT = '2026-01-12T01:30:00.000Z'
const SAMPLE_STARTED_AT = '2026-01-12T05:00:00.000Z'
const SAMPLE_COMPLETED_AT = '2026-01-13T03:15:00.000Z'

/**
 * A filled-in example form for the Report Settings previews: the real letterhead and settings with sample
 * request details. Fixed dates keep server and browser renders identical.
 */
export function sampleWorkOrderForm(letterhead: FormLetterhead, settings: ReportSettings): WorkOrderFormData {
  const costRows: FormCostRow[] = [
    { description: 'Labour', qtyUnit: '2 hr', providedBy: providedByLabel('engineering'), unitCost: 450, totalCost: 900, excluded: false },
    { description: 'Faucet cartridge', qtyUnit: '1 pc', providedBy: providedByLabel('engineering'), unitCost: 850, totalCost: 850, excluded: false },
    { description: 'Silicone sealant', qtyUnit: '1 tube', providedBy: providedByLabel('tenant'), unitCost: 280, totalCost: 280, excluded: true },
  ]
  return {
    status: 'completed',
    corporation: letterhead.corporation,
    addressLine: letterhead.addressLine,
    contactLine: letterhead.contactLine,
    logoUrl: settings.logoUrl,
    title: settings.title,
    subtitle: settings.subtitle,
    sections: settings.sections,
    date: SAMPLE_REPORTED_AT,
    woNumber: 'WO-SAMPLE',
    tenantLessee: 'Sample Tenant Inc.',
    contactPerson: 'Maria Santos',
    contactDetail: 'maria.santos@example.com',
    location: '12th Floor, Pantry',
    startAt: SAMPLE_STARTED_AT,
    completedAt: SAMPLE_COMPLETED_AT,
    serviceProvider: letterhead.propertyName,
    serviceContact: 'Jose Reyes',
    leadTime: getPriorityOption('medium')?.sla ?? null,
    description: 'The pantry sink faucet is leaking and water collects under the cabinet.',
    photos: settings.sections.photos ? Array.from({ length: SAMPLE_PHOTO_COUNT }, () => SAMPLE_PHOTO_URL) : [],
    costRows,
    hasExcludedRows: costRows.some((row) => row.excluded),
    estimatedTotal: costRows.filter((row) => !row.excluded).reduce((sum, row) => sum + (row.totalCost ?? 0), 0),
    terms: settings.terms,
    preparedBy: { name: 'Jose Reyes', position: 'Service Group' },
    notedBy: { name: 'Ana Cruz', position: 'Head Engineer' },
    tenantApproval: { name: 'Maria Santos', date: SAMPLE_STARTED_AT, signature: null },
    acknowledgments: Array.from({ length: ACKNOWLEDGMENT_ROWS }, (_, index) =>
      index === 0
        ? { technician: 'Jose Reyes', date: SAMPLE_COMPLETED_AT, acknowledgedBy: 'Maria Santos', signature: null, signedAt: SAMPLE_COMPLETED_AT }
        : { technician: null, date: null, acknowledgedBy: null, signature: null, signedAt: null }
    ),
  }
}
