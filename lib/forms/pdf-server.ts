import type { SupabaseClient } from '@supabase/supabase-js'
import { FORM_PROPERTY_SELECT, fetchFormLogo } from '@/lib/work-order-form'
import { buildFormLetterhead, type FormProfile } from '@/lib/work-order-form-data'
import { formatPHTDateTime } from '@/lib/utils'
import type { FormPdfBranding } from '@/components/pdf/forms/FormPdf'
import { formPdfFileName, renderFormPdfBuffer } from './pdf'
import { draftSchemaOf, loadTemplate, loadVersion, type SubmissionRow, type TemplateRow } from './server'
import { FORM_STATUS_LABELS } from './status'

/** Tenant form PDFs with the property's letterhead and Report Settings logo (D38). Server-only. */

function first<T>(value: T | T[] | null | undefined): T | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null
}

/** The property's letterhead (Organization Profile, then Company Profile) and its report logo. */
export async function loadFormBranding(service: SupabaseClient, propertyId: string) {
  const { data } = await service.from('properties').select(FORM_PROPERTY_SELECT).eq('id', propertyId).maybeSingle()
  const row = (data ?? {}) as FormProfile & { fax?: string | null; report_logo_url?: string | null; organization?: FormProfile | FormProfile[] | null }
  const letterhead = buildFormLetterhead(row, first(row.organization))
  const branding: FormPdfBranding = { corporation: letterhead.corporation, addressLine: letterhead.addressLine, contactLine: letterhead.contactLine }
  const logo = await fetchFormLogo(service, row.report_logo_url ?? null)
  return { branding, logo }
}

/** A submitted (or draft) form as its PDF. */
export async function renderSubmissionPdf(service: SupabaseClient, submission: SubmissionRow, template?: TemplateRow | null) {
  const [version, loadedTemplate, { data: company }] = await Promise.all([
    loadVersion(service, submission.version_id),
    template ? Promise.resolve(template) : loadTemplate(service, submission.property_id, submission.template_id),
    service.from('tenant_companies').select('name').eq('id', submission.company_id).maybeSingle(),
  ])
  if (!version || !loadedTemplate) return null
  const { branding, logo } = await loadFormBranding(service, submission.property_id)
  const buffer = await renderFormPdfBuffer({
    schema: version.schema,
    values: submission.data,
    branding,
    logo,
    meta: {
      title: loadedTemplate.name,
      controlNo: submission.control_no,
      companyName: (company?.name as string | undefined) ?? null,
      submittedAt: submission.submitted_at ? formatPHTDateTime(submission.submitted_at) : null,
      revision: submission.revision,
      statusLabel: FORM_STATUS_LABELS[submission.status],
      decidedAt: submission.decided_at ? formatPHTDateTime(submission.decided_at) : null,
      decidedBy: submission.decided_by_name,
      approved: submission.status === 'approved',
    },
  })
  return { buffer, fileName: formPdfFileName(loadedTemplate.name, submission.control_no) }
}

/**
 * The current version of a template as a blank form to print and fill by hand; with `draft`, the unpublished
 * draft instead (the template editor's preview).
 */
export async function renderBlankTemplatePdf(service: SupabaseClient, template: TemplateRow, options: { draft?: boolean } = {}) {
  let schema
  if (options.draft) {
    const draft = draftSchemaOf(template)
    if ('error' in draft) return null
    schema = draft.schema
  } else {
    if (!template.current_version_id) return null
    const version = await loadVersion(service, template.current_version_id)
    if (!version) return null
    schema = version.schema
  }
  const { branding, logo } = await loadFormBranding(service, template.property_id)
  const buffer = await renderFormPdfBuffer({
    schema,
    values: {},
    branding,
    logo,
    blank: true,
    meta: { title: template.name, controlNo: null, companyName: null, submittedAt: null, revision: 0, statusLabel: null, decidedAt: null, decidedBy: null, approved: false },
  })
  return { buffer, fileName: formPdfFileName(template.name) }
}
