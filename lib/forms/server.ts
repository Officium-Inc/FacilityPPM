import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeForSlug, type Denied, type Session } from '@/lib/authz/guard'
import { actorRoleLabel, type Actor } from '@/lib/authz/actor'
import { can, type Action } from '@/lib/authz/permissions'
import { FORM_SUBMISSION_SCOPE_COLUMNS, submissionScopeRecord } from '@/lib/authz/records'
import { loadMembersWithPermission } from '@/lib/property-roles'
import { phtDate } from '@/lib/time'
import { loadCompanyUnits } from '@/lib/structure'
import { fileRouteUrl, formTemplateImageUrl } from '@/lib/storage-urls'
import { BUILTIN_FORMS, BUILTIN_FORM_KEYS, isBuiltinFormKey, type BuiltinFormKey } from './builtin'
import { parseTemplateSchema, type DocumentParseOptions } from './document'
import {
  applyOverrides,
  parseRequiredDocuments,
  type FormData,
  type FormSchema,
  type PrefillContext,
  type RequiredDocument,
  type SchemaOverrides,
} from './schema'
import { isStaffVisibleSubmission, type FormOrigin, type FormStatus } from './status'

/** Server helpers of the tenant forms (D38). Callers authorize first; these use the service client. */

type Service = SupabaseClient

export const TEMPLATE_COLUMNS =
  'id, property_id, kind, builtin_key, name, description, instructions, is_enabled, tenant_can_start, audience_type, default_reviewer_id, draft_schema, draft_overrides, draft_documents, current_version_id, control_prefix, control_digits, reference_pdf_url, reference_pdf_name, sort_order, archived_at, created_at, updated_at'

export const SUBMISSION_COLUMNS = `${FORM_SUBMISSION_SCOPE_COLUMNS}, template_id, version_id, data, control_no, work_order_id, request_batch_id, requested_by_name, request_note, due_at, reminder_sent_at, created_by, submitted_by, submitted_at, first_submitted_at, decided_by, decided_by_name, decided_at, decision_remarks, seen_at, seen_by, seen_by_name, created_at, updated_at`

export interface TemplateRow {
  id: string
  property_id: string
  kind: 'builtin' | 'custom'
  builtin_key: BuiltinFormKey | null
  name: string
  description: string | null
  instructions: string | null
  is_enabled: boolean
  tenant_can_start: boolean
  audience_type: 'all' | 'companies'
  default_reviewer_id: string | null
  draft_schema: unknown
  draft_overrides: SchemaOverrides
  draft_documents: unknown
  current_version_id: string | null
  control_prefix: string
  control_digits: number
  reference_pdf_url: string | null
  reference_pdf_name: string | null
  sort_order: number
  archived_at: string | null
  created_at: string
  updated_at: string
}

export interface VersionRow {
  id: string
  template_id: string
  property_id: string
  version: number
  schema: FormSchema
  required_documents: RequiredDocument[]
  created_at: string
}

export interface SubmissionRow {
  id: string
  property_id: string
  company_id: string
  template_id: string
  version_id: string
  reviewer_id: string | null
  requested_by: string | null
  origin: FormOrigin
  status: FormStatus
  revision: number
  data: FormData
  control_no: string | null
  work_order_id: string | null
  request_batch_id: string | null
  requested_by_name: string | null
  request_note: string | null
  due_at: string | null
  reminder_sent_at: string | null
  created_by: string | null
  submitted_by: string | null
  submitted_at: string | null
  first_submitted_at: string | null
  decided_by: string | null
  decided_by_name: string | null
  decided_at: string | null
  decision_remarks: string | null
  seen_at: string | null
  seen_by: string | null
  seen_by_name: string | null
  created_at: string
  updated_at: string
}

export interface FileRow {
  id: string
  submission_id: string
  requirement_key: string
  file_url: string
  file_name: string
  mime_type: string
  size_bytes: number
  created_at: string
}

export const FILE_COLUMNS = 'id, submission_id, requirement_key, file_url, file_name, mime_type, size_bytes, created_at'

/** Images a document form may show: only this template's own uploads (stored URL form). */
export function templateDocumentOptions(template: Pick<TemplateRow, 'id' | 'property_id'>): DocumentParseOptions {
  return { normalizeImage: (src) => formTemplateImageUrl(src, template.property_id, template.id) }
}

/**
 * The schema a template publishes next (its draft): a built-in form with its overrides, or a custom form (a field
 * list, or a document form, D38).
 */
export function draftSchemaOf(
  template: Pick<TemplateRow, 'id' | 'property_id' | 'kind' | 'builtin_key' | 'draft_schema' | 'draft_overrides'>
): { schema: FormSchema } | { error: string } {
  if (template.kind === 'builtin') {
    if (!isBuiltinFormKey(template.builtin_key)) return { error: 'Unknown built-in form.' }
    return { schema: applyOverrides(BUILTIN_FORMS[template.builtin_key].schema, template.draft_overrides) }
  }
  return parseTemplateSchema(template.draft_schema, templateDocumentOptions(template))
}

/**
 * Whether the template's draft differs from its current version (fields, required choices, supporting documents),
 * and the draft's error when it cannot be published as it is.
 */
export function draftState(template: TemplateRow, current: Pick<VersionRow, 'schema' | 'required_documents'> | null): { unpublished: boolean; error: string | null } {
  const draft = draftSchemaOf(template)
  const documents = parseRequiredDocuments(template.draft_documents)
  if ('error' in draft) return { unpublished: true, error: draft.error }
  if ('error' in documents) return { unpublished: true, error: documents.error }
  if (!current) return { unpublished: true, error: null }
  const changed = JSON.stringify(draft.schema) !== JSON.stringify(current.schema) || JSON.stringify(documents.documents) !== JSON.stringify(current.required_documents ?? [])
  return { unpublished: changed, error: null }
}

/** Publishes the template's draft as its next version and makes it current. */
export async function publishTemplateVersion(service: Service, template: TemplateRow, publishedBy: string | null) {
  const draft = draftSchemaOf(template)
  if ('error' in draft) return { error: draft.error }
  const documents = parseRequiredDocuments(template.draft_documents)
  if ('error' in documents) return { error: documents.error }

  const { data: latest } = await service
    .from('form_template_versions')
    .select('version')
    .eq('template_id', template.id)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle()
  const version = ((latest?.version as number | undefined) ?? 0) + 1
  const { data: created, error } = await service
    .from('form_template_versions')
    .insert({ template_id: template.id, property_id: template.property_id, version, schema: draft.schema, required_documents: documents.documents, published_by: publishedBy })
    .select('id, version')
    .single()
  if (error) return { error: error.code === '23505' ? 'Another version was published at the same time. Reload and try again.' : error.message }

  await service.from('form_templates').update({ current_version_id: created.id, updated_at: new Date().toISOString() }).eq('id', template.id)
  return { versionId: created.id as string, version: created.version as number }
}

/**
 * Makes sure the property has the four built-in forms (disabled until an administrator enables them), each with
 * a published version 1. Safe to run on every page load and concurrently.
 */
export async function ensureBuiltinTemplates(service: Service, propertyId: string) {
  const { data: existing } = await service.from('form_templates').select(TEMPLATE_COLUMNS).eq('property_id', propertyId).eq('kind', 'builtin')
  const rows = (existing ?? []) as TemplateRow[]
  const missing = BUILTIN_FORM_KEYS.filter((key) => !rows.some((row) => row.builtin_key === key))
  if (missing.length) {
    await service.from('form_templates').upsert(
      missing.map((key) => ({
        property_id: propertyId,
        kind: 'builtin',
        builtin_key: key,
        name: BUILTIN_FORMS[key].name,
        description: BUILTIN_FORMS[key].description,
        instructions: BUILTIN_FORMS[key].instructions,
        control_digits: BUILTIN_FORMS[key].controlDigits,
        draft_documents: BUILTIN_FORMS[key].documents,
        sort_order: BUILTIN_FORM_KEYS.indexOf(key) * 10,
      })),
      { onConflict: 'property_id,builtin_key', ignoreDuplicates: true }
    )
  }
  const { data: all } = await service.from('form_templates').select(TEMPLATE_COLUMNS).eq('property_id', propertyId).eq('kind', 'builtin')
  for (const template of ((all ?? []) as TemplateRow[]).filter((row) => !row.current_version_id)) {
    await publishTemplateVersion(service, template, null)
  }
}

export async function loadTemplate(service: Service, propertyId: string, id: string): Promise<TemplateRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await service.from('form_templates').select(TEMPLATE_COLUMNS).eq('id', id).eq('property_id', propertyId).maybeSingle()
  return (data as TemplateRow | null) ?? null
}

export async function loadVersion(service: Service, versionId: string): Promise<VersionRow | null> {
  const { data } = await service.from('form_template_versions').select('id, template_id, property_id, version, schema, required_documents, created_at').eq('id', versionId).maybeSingle()
  return (data as VersionRow | null) ?? null
}

/** Whether a template is offered to a company (enabled, not archived, audience). */
export async function isTemplateOfferedTo(service: Service, template: TemplateRow, companyId: string) {
  if (!template.is_enabled || template.archived_at || !template.current_version_id) return false
  if (template.audience_type === 'all') return true
  const { data } = await service.from('form_template_companies').select('company_id').eq('template_id', template.id).eq('company_id', companyId).maybeSingle()
  return Boolean(data)
}

/** Enabled templates offered to a company, in display order. */
export async function loadTemplatesForCompany(service: Service, propertyId: string, companyId: string): Promise<TemplateRow[]> {
  const [{ data }, { data: audience }] = await Promise.all([
    service
      .from('form_templates')
      .select(TEMPLATE_COLUMNS)
      .eq('property_id', propertyId)
      .eq('is_enabled', true)
      .is('archived_at', null)
      .not('current_version_id', 'is', null)
      .order('sort_order')
      .order('name'),
    service.from('form_template_companies').select('template_id').eq('property_id', propertyId).eq('company_id', companyId),
  ])
  const allowed = new Set((audience ?? []).map((row) => row.template_id as string))
  return ((data ?? []) as TemplateRow[]).filter((row) => row.audience_type === 'all' || allowed.has(row.id))
}

/** The details new forms are prefilled with: the company profile (029), the member and the work order. */
export async function loadPrefillContext(
  service: Service,
  propertyId: string,
  companyId: string,
  member: { name: string; email: string; engineerId: string | null },
  workOrderNumber: string | null = null
): Promise<PrefillContext> {
  const [{ data: company }, units, { data: representative }, { data: memberRow }] = await Promise.all([
    service.from('tenant_companies').select('*').eq('id', companyId).eq('property_id', propertyId).maybeSingle(),
    loadCompanyUnits(service, propertyId, companyId),
    service
      .from('tenant_company_contacts')
      .select('full_name, phone, email')
      .eq('company_id', companyId)
      .eq('kind', 'representative')
      .order('sort_order')
      .limit(1)
      .maybeSingle(),
    member.engineerId ? service.from('engineers').select('phone').eq('id', member.engineerId).maybeSingle() : Promise.resolve({ data: null }),
  ])
  // The spaces the company leases ("12F · 12A", "14F (whole floor)"), for fields like Area of works (D39)
  const floorLabels = units.map((unit) => unit.location)
  const companyRow = (company ?? {}) as Record<string, string | null>
  return {
    company: {
      name: companyRow.name ?? '',
      legal_name: companyRow.legal_name ?? null,
      main_phone: companyRow.main_phone ?? null,
      fax: companyRow.fax ?? null,
      business_address: companyRow.business_address ?? null,
      floors: floorLabels,
    },
    member: { name: member.name, email: member.email, phone: (memberRow as { phone?: string | null } | null)?.phone ?? null },
    representative: representative
      ? { name: representative.full_name as string, phone: (representative.phone as string | null) ?? null, email: (representative.email as string | null) ?? null }
      : null,
    workOrderNumber,
    today: phtDate(),
  }
}

/** Members who may review forms of the property: active staff whose role holds forms.review. */
export async function loadReviewers(service: Service, propertyId: string) {
  return loadMembersWithPermission(service, propertyId, 'forms.review', { portal: 'staff' })
}

export async function isEligibleReviewer(service: Service, propertyId: string, engineerId: unknown) {
  if (typeof engineerId !== 'string') return false
  return (await loadReviewers(service, propertyId)).some((member) => member.id === engineerId)
}

function notFound(): Denied {
  return { ok: false, response: NextResponse.json({ error: 'Form not found.' }, { status: 404 }) }
}

/**
 * Authorizes `action` on one submission of the property `slug` (D38): tenants only their company's; staff by
 * scope (assigned: forms they review or requested), never tenant drafts. Anything else is a 404.
 */
export async function authorizeSubmission(
  session: Session,
  slug: string,
  id: string,
  action: Action
): Promise<{ ok: true; actor: Actor; propertyId: string; submission: SubmissionRow } | Denied> {
  const access = await authorizeForSlug(session, slug, action)
  if (!access.ok) return access
  if (!/^[0-9a-f-]{36}$/i.test(id)) return notFound()
  const { data } = await session.service.from('form_submissions').select(SUBMISSION_COLUMNS).eq('id', id).eq('property_id', access.propertyId).maybeSingle()
  const submission = data as SubmissionRow | null
  if (!submission) return notFound()
  const { actor } = access
  if (!can(actor, action, submissionScopeRecord(submission, actor))) return notFound()
  const tenant = actor.kind === 'member' && actor.portal === 'tenant'
  if (!tenant && !isStaffVisibleSubmission(submission)) return notFound()
  return { ok: true, actor, propertyId: access.propertyId, submission }
}

/** Activity entry of a submission. Never throws. */
export async function logFormEvent(
  service: Service,
  submission: Pick<SubmissionRow, 'id' | 'property_id' | 'revision'>,
  event: { type: string; actor: Actor | null; remarks?: string | null; metadata?: Record<string, unknown>; revision?: number }
) {
  try {
    const { error } = await service.from('form_submission_events').insert({
      submission_id: submission.id,
      property_id: submission.property_id,
      event_type: event.type,
      revision: event.revision ?? submission.revision,
      actor_engineer_id: event.actor?.kind === 'member' ? event.actor.engineerId : null,
      actor_name: event.actor?.name?.slice(0, 120) ?? null,
      actor_role: event.actor ? actorRoleLabel(event.actor).slice(0, 80) : null,
      remarks: event.remarks ?? null,
      metadata: event.metadata ?? {},
    })
    if (error && error.code !== '23505') console.error('[forms] failed to log event:', error.message)
    return !error
  } catch (error) {
    console.error('[forms] failed to log event:', error instanceof Error ? error.message : error)
    return false
  }
}

/** Template names by id (lists). */
export async function loadTemplateNames(service: Service, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>()
  const { data } = await service.from('form_templates').select('id, name').in('id', [...new Set(ids)])
  return new Map((data ?? []).map((row) => [row.id as string, row.name as string]))
}

export interface ClientFormFile {
  id: string
  requirementKey: string
  name: string
  url: string
  mimeType: string
  size: number
}

/** A supporting document for the browser (through the authenticated file route). */
export function fileForClient(row: FileRow): ClientFormFile {
  return { id: row.id, requirementKey: row.requirement_key, name: row.file_name, url: fileRouteUrl(row.file_url), mimeType: row.mime_type, size: Number(row.size_bytes) }
}
