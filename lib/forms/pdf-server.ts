import type { SupabaseClient } from '@supabase/supabase-js'
import { FORM_PROPERTY_SELECT, fetchFormLogo } from '@/lib/work-order-form'
import { buildFormLetterhead, type FormProfile } from '@/lib/work-order-form-data'
import { formatPHTDateTime } from '@/lib/utils'
import type { FormPdfBranding } from '@/components/pdf/forms/FormPdf'
import { formPdfFileName, renderFormPdfBuffer } from './pdf'
import { draftSchemaOf, loadTemplate, loadVersion, type SubmissionRow, type TemplateRow } from './server'
import { FORM_STATUS_LABELS } from './status'
import { walkDocument } from './document'
import type { FormSchema } from './schema'
import { downloadStoredFile } from '@/lib/storage-files'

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

/**
 * The images of a document form as data URLs, by stored URL (react-pdf embeds them; template images are PNG).
 * Images that cannot be read are left out.
 */
export async function loadDocumentImages(service: SupabaseClient, schema: FormSchema): Promise<Record<string, string>> {
  if (schema.layout !== 'document' || !schema.document) return {}
  const sources = new Set<string>()
  walkDocument(schema.document, (node) => {
    if (node.type === 'image') sources.add(node.attrs.src)
  })
  const entries = await Promise.all(
    [...sources].map(async (src) => {
      const file = await downloadStoredFile(service, src)
      if (!file || !/^image\/(png|jpeg)$/.test(file.contentType)) return null
      return [src, `data:${file.contentType};base64,${file.buffer.toString('base64')}` as string] as const
    })
  )
  return Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry !== null))
}

/** A submitted (or draft) form as its PDF. */
export async function renderSubmissionPdf(service: SupabaseClient, submission: SubmissionRow, template?: TemplateRow | null) {
  const [version, loadedTemplate, { data: company }] = await Promise.all([
    loadVersion(service, submission.version_id),
    template ? Promise.resolve(template) : loadTemplate(service, submission.property_id, submission.template_id),
    service.from('tenant_companies').select('name').eq('id', submission.company_id).maybeSingle(),
  ])
  if (!version || !loadedTemplate) return null
  const [{ branding, logo }, images] = await Promise.all([loadFormBranding(service, submission.property_id), loadDocumentImages(service, version.schema)])
  const buffer = await renderFormPdfBuffer({
    schema: version.schema,
    values: submission.data,
    branding,
    logo,
    images,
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
  const [{ branding, logo }, images] = await Promise.all([loadFormBranding(service, template.property_id), loadDocumentImages(service, schema)])
  const buffer = await renderFormPdfBuffer({
    schema,
    values: {},
    branding,
    logo,
    images,
    blank: true,
    meta: { title: template.name, controlNo: null, companyName: null, submittedAt: null, revision: 0, statusLabel: null, decidedAt: null, decidedBy: null, approved: false },
  })
  return { buffer, fileName: formPdfFileName(template.name) }
}
