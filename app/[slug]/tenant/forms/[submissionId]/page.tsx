import { notFound } from 'next/navigation'
import { can } from '@/lib/authz/permissions'
import { formNotices, formText } from '@/lib/forms/builtin'
import { applyPrefill, type FormSchema } from '@/lib/forms/schema'
import {
  FILE_COLUMNS,
  SUBMISSION_COLUMNS,
  fileForClient,
  loadPrefillContext,
  loadTemplate,
  loadVersion,
  type FileRow,
  type SubmissionRow,
} from '@/lib/forms/server'
import { canTenantEdit, isOverdue } from '@/lib/forms/status'
import { getTenantPortalContext } from '@/lib/tenant'
import TenantFormClient, { type FormHistoryItem } from './TenantFormClient'

interface Props {
  params: Promise<{ slug: string; submissionId: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HISTORY_EVENTS = ['requested', 'created', 'submitted', 'resubmitted', 'approved', 'returned', 'rejected', 'cancelled']

/** One of the company's forms (D38): fill in, save, submit; or view it and download its PDF. */
export default async function TenantFormPage({ params }: Props) {
  const { slug, submissionId } = await params
  const context = await getTenantPortalContext(slug)
  const { actor, service, property } = context
  if (!can(actor, 'forms.view') || !actor.companyId || !UUID.test(submissionId)) notFound()

  const { data } = await service
    .from('form_submissions')
    .select(SUBMISSION_COLUMNS)
    .eq('id', submissionId)
    .eq('property_id', property.id)
    .eq('company_id', actor.companyId)
    .maybeSingle()
  const submission = data as SubmissionRow | null
  if (!submission) notFound()

  const [template, version, { data: fileRows }, { data: events }, { data: workOrder }, { data: propertyRow }] = await Promise.all([
    loadTemplate(service, property.id, submission.template_id),
    loadVersion(service, submission.version_id),
    service.from('form_submission_files').select(FILE_COLUMNS).eq('submission_id', submissionId).order('created_at'),
    service
      .from('form_submission_events')
      .select('id, event_type, revision, actor_name, actor_role, remarks, created_at')
      .eq('submission_id', submissionId)
      .in('event_type', HISTORY_EVENTS)
      .order('created_at'),
    submission.work_order_id ? service.from('work_orders').select('id, wo_number').eq('id', submission.work_order_id).maybeSingle() : Promise.resolve({ data: null }),
    service.from('properties').select('name, legal_name').eq('id', property.id).maybeSingle(),
  ])
  if (!template || !version) notFound()

  const corporation = (propertyRow?.legal_name as string | null) || (propertyRow?.name as string | null) || property.name
  // Fixed statements name the property (e.g. its fit-out rules)
  const schema: FormSchema = {
    ...version.schema,
    fields: version.schema.fields.map((field) => (field.type === 'checkbox' ? { ...field, statement: formText(field.statement, corporation) } : field)),
  }
  const editable = can(actor, 'forms.submit') && canTenantEdit(submission.status)
  const values = editable
    ? applyPrefill(schema, await loadPrefillContext(service, property.id, actor.companyId, { name: actor.name, email: actor.email ?? '', engineerId: actor.engineerId }, (workOrder?.wo_number as string | undefined) ?? null), submission.data)
    : submission.data

  const history: FormHistoryItem[] = ((events ?? []) as Array<{ id: string; event_type: string; revision: number; actor_name: string | null; actor_role: string | null; remarks: string | null; created_at: string }>).map((event) => ({
    id: event.id,
    type: event.event_type,
    by: event.actor_role === 'tenant' ? event.actor_name : event.actor_name ? `${event.actor_name} (property management)` : null,
    remarks: event.remarks,
    at: event.created_at,
  }))

  return (
    <TenantFormClient
      slug={slug}
      form={{
        id: submission.id,
        name: template.name,
        instructions: template.instructions,
        status: submission.status,
        origin: submission.origin,
        controlNo: submission.control_no,
        revision: submission.revision,
        dueAt: submission.due_at,
        overdue: isOverdue(submission),
        requestedBy: submission.requested_by_name,
        requestNote: submission.request_note,
        workOrder: workOrder ? { id: workOrder.id as string, number: workOrder.wo_number as string } : null,
        decisionRemarks: submission.decision_remarks,
        decidedAt: submission.decided_at,
        submittedAt: submission.submitted_at,
        seenAt: submission.seen_at,
      }}
      schema={schema}
      initialValues={values}
      documents={version.required_documents ?? []}
      files={((fileRows ?? []) as FileRow[]).map(fileForClient)}
      notices={formNotices(schema.layout, corporation)}
      history={history}
      editable={editable}
      canDiscard={editable && submission.origin === 'tenant' && submission.status === 'draft'}
    />
  )
}
