import { notFound } from 'next/navigation'
import { requirePage } from '@/lib/authz/guard'
import { BUILTIN_FORMS, isBuiltinFormKey } from '@/lib/forms/builtin'
import { mapDocumentImages, parseTemplateSchema } from '@/lib/forms/document'
import { parseRequiredDocuments, type FormSchema } from '@/lib/forms/schema'
import { draftState, loadReviewers, loadTemplate, templateDocumentOptions, type VersionRow } from '@/lib/forms/server'
import { fileRouteUrl } from '@/lib/storage-urls'
import TemplateEditorClient, { type BuiltinRequiredField, type VersionItem } from './TemplateEditorClient'

interface Props {
  params: Promise<{ slug: string; templateId: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One form template (forms.manage, D38): settings, fields or required choices, documents, versions. */
export default async function FormTemplatePage({ params }: Props) {
  const { slug, templateId } = await params
  const { service, property } = await requirePage(slug, 'forms.manage')
  if (!UUID.test(templateId)) notFound()
  const template = await loadTemplate(service, property.id, templateId)
  if (!template) notFound()

  const [{ data: versionRows }, { data: audienceRows }, { data: companyRows }, reviewers, { data: counter }, { count: submissionCount }] = await Promise.all([
    service
      .from('form_template_versions')
      .select('id, version, schema, required_documents, created_at, published_by, publisher:engineers!form_template_versions_published_by_fkey(full_name)')
      .eq('template_id', template.id)
      .order('version', { ascending: false }),
    service.from('form_template_companies').select('company_id').eq('template_id', template.id),
    service.from('tenant_companies').select('id, name, is_active').eq('property_id', property.id).order('name'),
    loadReviewers(service, property.id),
    service.from('form_control_counters').select('last_value').eq('template_id', template.id).maybeSingle(),
    service.from('form_submissions').select('id', { count: 'exact', head: true }).eq('template_id', template.id).not('control_no', 'is', null),
  ])

  type VersionWithPublisher = Pick<VersionRow, 'id' | 'version' | 'schema' | 'required_documents' | 'created_at'> & { publisher: unknown }
  const versions = (versionRows ?? []) as unknown as VersionWithPublisher[]
  const current = versions.find((version) => version.id === template.current_version_id) ?? null
  const state = draftState(template, current)

  const builtin = template.kind === 'builtin' && isBuiltinFormKey(template.builtin_key) ? BUILTIN_FORMS[template.builtin_key] : null
  const builtinFields: BuiltinRequiredField[] = builtin
    ? builtin.schema.fields
        .filter((field) => field.type !== 'section' && field.filledBy !== 'staff')
        .map((field) => ({
          key: field.key,
          label: field.label,
          locked: Boolean(field.locked),
          required: field.locked ? true : template.draft_overrides?.required?.[field.key] ?? Boolean(field.required),
          defaultRequired: Boolean(field.required),
          conditional: Boolean(field.requiredIf),
        }))
    : []

  let customSchema: FormSchema | null = null
  if (template.kind === 'custom') {
    const parsed = parseTemplateSchema(template.draft_schema, templateDocumentOptions(template))
    customSchema = 'schema' in parsed ? parsed.schema : current?.schema ?? null
    // Document forms: the editor shows images through the authenticated file route
    if (customSchema?.layout === 'document' && customSchema.document) {
      customSchema = { ...customSchema, document: mapDocumentImages(customSchema.document, (src) => fileRouteUrl(src)) }
    }
  }
  const documents = parseRequiredDocuments(template.draft_documents)
  const nextControl = Number(counter?.last_value ?? 0) + 1

  const versionItems: VersionItem[] = versions.map((version) => {
    const publisher = Array.isArray(version.publisher) ? version.publisher[0] : version.publisher
    return {
      id: version.id,
      version: version.version,
      publishedAt: version.created_at,
      publishedBy: (publisher as { full_name?: string | null } | null)?.full_name ?? null,
      fields: version.schema.fields.filter((field) => field.type !== 'section').length,
      current: version.id === template.current_version_id,
    }
  })

  return (
    <TemplateEditorClient
      slug={slug}
      template={{
        id: template.id,
        kind: template.kind,
        name: template.name,
        description: template.description ?? '',
        instructions: template.instructions ?? '',
        enabled: template.is_enabled,
        tenantCanStart: template.tenant_can_start,
        audienceType: template.audience_type,
        companyIds: (audienceRows ?? []).map((row) => row.company_id as string),
        defaultReviewerId: template.default_reviewer_id ?? '',
        controlPrefix: template.control_prefix,
        controlDigits: template.control_digits,
        nextControl,
        controlUsed: (submissionCount ?? 0) > 0,
        archived: Boolean(template.archived_at),
        published: Boolean(template.current_version_id),
        referencePdf: template.reference_pdf_url ? { name: template.reference_pdf_name ?? 'Reference.pdf', url: fileRouteUrl(template.reference_pdf_url) } : null,
      }}
      draft={{ unpublished: state.unpublished, error: state.error }}
      builtinFields={builtinFields}
      customSchema={customSchema}
      documents={'documents' in documents ? documents.documents : []}
      companies={(companyRows ?? []).map((row) => ({ id: row.id as string, name: row.name as string, active: row.is_active !== false }))}
      reviewers={reviewers.map((member) => ({ id: member.id, name: member.full_name }))}
      versions={versionItems}
    />
  )
}
