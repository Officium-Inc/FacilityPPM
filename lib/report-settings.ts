import { fileOwnerFromPath, parseStorageUrl } from '@/lib/storage-urls'
import { DEFAULT_WORK_ORDER_TERMS } from '@/lib/work-order-terms'

/**
 * Report Settings (migration 028): what a property prints on its service report, the Work Order Request form.
 * Pure and client-safe; the limits match the CHECK constraints of 028.
 */

export const DEFAULT_REPORT_TITLE = 'WORK ORDER REQUEST'
export const DEFAULT_REPORT_SUBTITLE = 'Maintenance and Engineering Service Report'

export const REPORT_TITLE_MAX = 40
export const REPORT_SUBTITLE_MAX = 120
export const REPORT_TERMS_MAX = 4000

/** Logo uploads: the bucket (migration 028 checks it), the raw size limit and the accepted types. */
export const REPORT_LOGO_BUCKET = 'receipts'
export const REPORT_LOGO_MAX_BYTES = 5 * 1024 * 1024
export const REPORT_LOGO_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp']

/** Optional sections of the form. Request details and approvals are always printed. */
export const REPORT_SECTIONS = [
  { key: 'photos', label: 'Report photos', description: 'Inspection photos under the description of work' },
  { key: 'materials', label: 'Materials, tools and labor', description: 'The cost table and the estimated total' },
  { key: 'terms', label: 'Terms and conditions', description: 'The terms text below' },
  { key: 'acknowledgment', label: 'Service acknowledgment', description: 'Technician and requestor rows completed after the work' },
] as const

export type ReportSection = (typeof REPORT_SECTIONS)[number]['key']
export type ReportSectionVisibility = Record<ReportSection, boolean>

export const REPORT_SECTION_KEYS: readonly ReportSection[] = REPORT_SECTIONS.map((section) => section.key)

function isReportSection(value: unknown): value is ReportSection {
  return typeof value === 'string' && (REPORT_SECTION_KEYS as readonly string[]).includes(value)
}

/** The report columns of a `properties` row (all optional: older databases and partial selects). */
export interface ReportSettingsRow {
  report_logo_url?: string | null
  report_title?: string | null
  report_subtitle?: string | null
  report_hidden_sections?: string[] | null
  work_order_terms?: string | null
}

/** Settings as printed: blanks replaced by the defaults. */
export interface ReportSettings {
  logoUrl: string | null
  title: string
  subtitle: string
  terms: string
  sections: ReportSectionVisibility
}

function present(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

export function sectionVisibility(hidden: readonly unknown[] | null | undefined): ReportSectionVisibility {
  const hiddenSet = new Set((hidden ?? []).filter(isReportSection))
  return Object.fromEntries(REPORT_SECTION_KEYS.map((key) => [key, !hiddenSet.has(key)])) as ReportSectionVisibility
}

export function resolveReportSettings(row: ReportSettingsRow | null | undefined): ReportSettings {
  return {
    logoUrl: present(row?.report_logo_url),
    title: present(row?.report_title) ?? DEFAULT_REPORT_TITLE,
    subtitle: present(row?.report_subtitle) ?? DEFAULT_REPORT_SUBTITLE,
    terms: present(row?.work_order_terms) ?? DEFAULT_WORK_ORDER_TERMS,
    sections: sectionVisibility(row?.report_hidden_sections),
  }
}

/** What the Report Settings form saves. Null means "use the default". */
export interface ReportSettingsInput {
  title: string | null
  subtitle: string | null
  terms: string | null
  hiddenSections: ReportSection[]
}

type ParseResult = { ok: true; value: ReportSettingsInput } | { ok: false; error: string }

/** One line: newlines and runs of spaces become one space. */
function singleLine(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}

/** Validates the body of PATCH /api/properties/[slug]/report-settings. */
export function parseReportSettingsInput(body: unknown): ParseResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Invalid request.' }
  const input = body as Record<string, unknown>

  for (const key of ['title', 'subtitle', 'terms'] as const) {
    if (input[key] !== undefined && input[key] !== null && typeof input[key] !== 'string') {
      return { ok: false, error: 'Invalid request.' }
    }
  }

  const title = singleLine((input.title as string | null | undefined) ?? '')
  if (title.length > REPORT_TITLE_MAX) return { ok: false, error: `The title can be at most ${REPORT_TITLE_MAX} characters.` }

  const subtitle = singleLine((input.subtitle as string | null | undefined) ?? '')
  if (subtitle.length > REPORT_SUBTITLE_MAX) {
    return { ok: false, error: `The subtitle can be at most ${REPORT_SUBTITLE_MAX} characters.` }
  }

  const terms = ((input.terms as string | null | undefined) ?? '').replace(/\r\n?/g, '\n').trim()
  if (terms.length > REPORT_TERMS_MAX) {
    return { ok: false, error: `The terms and conditions can be at most ${REPORT_TERMS_MAX} characters.` }
  }

  const hidden = input.hiddenSections ?? []
  if (!Array.isArray(hidden) || !hidden.every(isReportSection)) return { ok: false, error: 'Unknown report section.' }

  return {
    ok: true,
    value: {
      // The defaults are stored as null, so a property keeps following them
      title: title && title !== DEFAULT_REPORT_TITLE ? title : null,
      subtitle: subtitle && subtitle !== DEFAULT_REPORT_SUBTITLE ? subtitle : null,
      terms: terms && terms !== DEFAULT_WORK_ORDER_TERMS ? terms : null,
      hiddenSections: REPORT_SECTION_KEYS.filter((key) => hidden.includes(key)),
    },
  }
}

/** The stored path of a new logo: `branding/<property>/<file>` (lib/storage-urls.ts maps it to the property). */
export function reportLogoPath(propertyId: string, fileName: string) {
  return `branding/${propertyId}/${fileName}`
}

/** The storage path of a property's stored logo URL, or null when the URL is not a logo of that property. */
export function reportLogoStoragePath(url: string | null | undefined, propertyId: string): string | null {
  const ref = parseStorageUrl(url)
  if (!ref || ref.bucket !== REPORT_LOGO_BUCKET) return null
  const owner = fileOwnerFromPath(ref.path)
  return owner?.kind === 'propertyBranding' && owner.propertyId === propertyId.toLowerCase() ? ref.path : null
}
