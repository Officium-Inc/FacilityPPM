import { notFound, redirect } from 'next/navigation'
import { requirePage } from '@/lib/authz/guard'
import { toBuilderPage } from '@/lib/forms/builder'
import { mapDocumentImages, parseTemplateSchema } from '@/lib/forms/document'
import { loadFormBranding } from '@/lib/forms/pdf-server'
import { draftState, loadTemplate, loadVersion, templateDocumentOptions } from '@/lib/forms/server'
import { fileRouteUrl } from '@/lib/storage-urls'
import DocumentStudioClient from './DocumentStudioClient'

interface Props {
  params: Promise<{ slug: string; templateId: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The document form editor (forms.manage, D38): a full-screen page for writing a custom form as a document. The
 * template's settings, supporting documents and versions stay on the template page.
 */
export default async function DocumentEditorPage({ params }: Props) {
  const { slug, templateId } = await params
  const { service, property } = await requirePage(slug, 'forms.manage')
  if (!UUID.test(templateId)) notFound()
  const template = await loadTemplate(service, property.id, templateId)
  if (!template) notFound()
  const settingsHref = `/${slug}/forms/templates/${template.id}`
  if (template.kind !== 'custom') redirect(settingsHref)

  const [current, { data: latest }, { branding, logo }] = await Promise.all([
    template.current_version_id ? loadVersion(service, template.current_version_id) : Promise.resolve(null),
    service.from('form_template_versions').select('version').eq('template_id', template.id).order('version', { ascending: false }).limit(1).maybeSingle(),
    loadFormBranding(service, property.id),
  ])

  // The draft, or the published version when the draft cannot be read; field-list forms are converted on the
  // template page first
  const parsed = parseTemplateSchema(template.draft_schema, templateDocumentOptions(template))
  const schema = 'schema' in parsed ? parsed.schema : current?.schema ?? null
  if (schema?.layout !== 'document' || !schema.document) redirect(settingsHref)
  const state = draftState(template, current)

  return (
    <DocumentStudioClient
      slug={slug}
      template={{
        id: template.id,
        name: template.name,
        enabled: template.is_enabled,
        archived: Boolean(template.archived_at),
        published: Boolean(template.current_version_id),
        currentVersion: current?.version ?? null,
        latestVersion: Number(latest?.version ?? 0),
      }}
      draft={{ unpublished: state.unpublished, error: state.error }}
      // Images go to the browser through the authenticated file route
      document={mapDocumentImages(schema.document, (src) => fileRouteUrl(src))}
      page={toBuilderPage(schema)}
      letterhead={{
        corporation: branding.corporation,
        addressLine: branding.addressLine ?? null,
        contactLine: branding.contactLine ?? null,
        logoUrl: logo ? `data:image/png;base64,${logo.data.toString('base64')}` : null,
      }}
    />
  )
}
