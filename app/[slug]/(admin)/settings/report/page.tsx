import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { REPORT_SECTION_KEYS, type ReportSection, type ReportSettingsRow } from '@/lib/report-settings'
import { fileRouteUrl } from '@/lib/storage-urls'
import { FORM_PROPERTY_SELECT } from '@/lib/work-order-form'
import { buildFormLetterhead, type FormProfile } from '@/lib/work-order-form-data'
import ReportSettingsClient from './ReportSettingsClient'

interface Props {
  params: Promise<{ slug: string }>
}

type PropertyRow = FormProfile & ReportSettingsRow & {
  fax?: string | null
  organization?: (FormProfile & { slug?: string | null }) | Array<FormProfile & { slug?: string | null }> | null
}

/** Settings → Report Settings: logo, title, sections and terms of the service report (migration 028). */
export default async function ReportSettingsPage({ params }: Props) {
  const { slug } = await params
  const { user, service, property: pageProperty, actor } = await requirePage(slug, 'portal.admin')

  const { data } = await service.from('properties').select(FORM_PROPERTY_SELECT).eq('id', pageProperty.id).maybeSingle()
  const property = (data ?? {}) as PropertyRow
  const organization = Array.isArray(property.organization) ? property.organization[0] ?? null : property.organization ?? null

  // Before migration 028 the columns are missing: the page shows the defaults and cannot save
  const migrated = 'report_hidden_sections' in property
  const orgSlugs = user.app_metadata?.org_slugs
  const orgSlug = organization?.slug ?? null
  const orgProfileHref = orgSlug && Array.isArray(orgSlugs) && orgSlugs.includes(orgSlug) ? `/org/${orgSlug}/settings` : null
  const logoUrl = property.report_logo_url?.trim() || null

  return (
    <ReportSettingsClient
      slug={slug}
      letterhead={buildFormLetterhead(property, organization)}
      initial={{
        title: property.report_title ?? '',
        subtitle: property.report_subtitle ?? '',
        terms: property.work_order_terms ?? '',
        hiddenSections: REPORT_SECTION_KEYS.filter((key: ReportSection) => (property.report_hidden_sections ?? []).includes(key)),
      }}
      initialLogoUrl={logoUrl ? fileRouteUrl(logoUrl) : null}
      canEdit={can(actor, 'property.profile.edit')}
      migrationPending={!migrated}
      orgProfileHref={orgProfileHref}
    />
  )
}
