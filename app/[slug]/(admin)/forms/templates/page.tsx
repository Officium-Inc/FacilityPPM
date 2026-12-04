import { requirePage } from '@/lib/authz/guard'
import { TEMPLATE_COLUMNS, draftState, ensureBuiltinTemplates, type TemplateRow, type VersionRow } from '@/lib/forms/server'
import TemplatesClient, { type TemplateListRow } from './TemplatesClient'

interface Props {
  params: Promise<{ slug: string }>
}

/** Form templates (forms.manage, D38): the built-in forms and the property's custom forms. */
export default async function FormTemplatesPage({ params }: Props) {
  const { slug } = await params
  const { service, property } = await requirePage(slug, 'forms.manage')
  await ensureBuiltinTemplates(service, property.id)

  const { data: templateData } = await service.from('form_templates').select(TEMPLATE_COLUMNS).eq('property_id', property.id).order('sort_order').order('name')
  const templates = (templateData ?? []) as TemplateRow[]
  const versionIds = templates.map((template) => template.current_version_id).filter((id): id is string => Boolean(id))
  const [{ data: versionData }, { data: audienceRows }, { data: submissionRows }] = await Promise.all([
    versionIds.length
      ? service.from('form_template_versions').select('id, version, schema, required_documents').in('id', versionIds)
      : Promise.resolve({ data: [] }),
    service.from('form_template_companies').select('template_id').eq('property_id', property.id),
    service.from('form_submissions').select('template_id, status').eq('property_id', property.id).neq('status', 'cancelled').or('origin.eq.requested,status.neq.draft'),
  ])
  const versions = new Map(((versionData ?? []) as Array<Pick<VersionRow, 'id' | 'version' | 'schema' | 'required_documents'>>).map((row) => [row.id, row]))
  const audienceCounts = new Map<string, number>()
  for (const row of audienceRows ?? []) audienceCounts.set(row.template_id as string, (audienceCounts.get(row.template_id as string) ?? 0) + 1)
  const usage = new Map<string, { total: number; pending: number }>()
  for (const row of submissionRows ?? []) {
    const entry = usage.get(row.template_id as string) ?? { total: 0, pending: 0 }
    entry.total += 1
    if (row.status === 'pending') entry.pending += 1
    usage.set(row.template_id as string, entry)
  }

  const rows: TemplateListRow[] = templates.map((template) => {
    const current = template.current_version_id ? versions.get(template.current_version_id) ?? null : null
    const state = draftState(template, current)
    return {
      id: template.id,
      name: template.name,
      description: template.description,
      kind: template.kind,
      enabled: template.is_enabled,
      tenantCanStart: template.tenant_can_start,
      audience: template.audience_type === 'all' ? 'All companies' : `${audienceCounts.get(template.id) ?? 0} compan${audienceCounts.get(template.id) === 1 ? 'y' : 'ies'}`,
      version: current?.version ?? null,
      unpublished: state.unpublished,
      archived: Boolean(template.archived_at),
      submissions: usage.get(template.id)?.total ?? 0,
      pending: usage.get(template.id)?.pending ?? 0,
    }
  })

  return <TemplatesClient slug={slug} rows={rows} />
}
