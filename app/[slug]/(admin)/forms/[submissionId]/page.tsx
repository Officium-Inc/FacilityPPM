import { notFound } from 'next/navigation'
import { requirePage } from '@/lib/authz/guard'
import { can, scopeOf } from '@/lib/authz/permissions'
import { submissionScopeRecord } from '@/lib/authz/records'
import { formText } from '@/lib/forms/builtin'
import { formatFormValue } from '@/lib/forms/format'
import type { FormData, FormSchema } from '@/lib/forms/schema'
import { FILE_COLUMNS, SUBMISSION_COLUMNS, fileForClient, loadReviewers, loadTemplate, loadVersion, type FileRow, type SubmissionRow } from '@/lib/forms/server'
import { isOverdue, isStaffVisibleSubmission, nextStatus } from '@/lib/forms/status'
import FormSubmissionClient, { type RevisionItem, type SubmissionEvent } from './FormSubmissionClient'

interface Props {
  params: Promise<{ slug: string; submissionId: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Labels of the fields whose answers differ between two revisions (signatures compared, never shown). */
function changedFields(schema: FormSchema, before: FormData, after: FormData) {
  return schema.fields
    .filter((field) => field.type !== 'section' && field.filledBy !== 'staff')
    .filter((field) => JSON.stringify(before[field.key] ?? null) !== JSON.stringify(after[field.key] ?? null))
    .map((field) => field.label)
}

/** One form submission for staff (D38): PDF preview, answers, files, decision, reviewer, history. */
export default async function FormSubmissionPage({ params }: Props) {
  const { slug, submissionId } = await params
  const { service, property, actor } = await requirePage(slug, 'forms.view')
  if (!UUID.test(submissionId)) notFound()

  const { data } = await service.from('form_submissions').select(SUBMISSION_COLUMNS).eq('id', submissionId).eq('property_id', property.id).maybeSingle()
  const submission = data as SubmissionRow | null
  if (!submission || !isStaffVisibleSubmission(submission)) notFound()
  const record = submissionScopeRecord(submission, actor)
  if (!can(actor, 'forms.view', record)) notFound()

  const [template, version, { data: fileRows }, { data: eventRows }, { data: revisionRows }, { data: company }, { data: workOrder }, { data: propertyRow }] = await Promise.all([
    loadTemplate(service, property.id, submission.template_id),
    loadVersion(service, submission.version_id),
    service.from('form_submission_files').select(FILE_COLUMNS).eq('submission_id', submission.id).order('created_at'),
    service
      .from('form_submission_events')
      .select('id, event_type, revision, actor_name, actor_role, remarks, created_at')
      .eq('submission_id', submission.id)
      .order('created_at', { ascending: false })
      .limit(200),
    service.from('form_submission_revisions').select('revision, data, submitted_at, submitted_by_name').eq('submission_id', submission.id).order('revision'),
    service.from('tenant_companies').select('id, name').eq('id', submission.company_id).eq('property_id', property.id).maybeSingle(),
    submission.work_order_id
      ? service.from('work_orders').select('id, wo_number, fault_description').eq('id', submission.work_order_id).maybeSingle()
      : Promise.resolve({ data: null }),
    service.from('properties').select('name, legal_name').eq('id', property.id).maybeSingle(),
  ])
  if (!template || !version) notFound()

  const corporation = (propertyRow?.legal_name as string | null) || (propertyRow?.name as string | null) || property.name
  const schema: FormSchema = {
    ...version.schema,
    fields: version.schema.fields.map((field) => (field.type === 'checkbox' ? { ...field, statement: formText(field.statement, corporation) } : field)),
  }

  const member = actor.kind === 'member' && actor.portal === 'staff'
  const canDecide = member && submission.status === 'pending' && can(actor, 'forms.review', record)
  const canAssign = member && scopeOf(actor, 'forms.review') === 'property' && !['approved', 'rejected', 'cancelled'].includes(submission.status)
  const canCancel = member && can(actor, 'forms.request', record) && nextStatus(submission, 'cancel', 'staff') === 'cancelled'
  const reviewers = canAssign || submission.reviewer_id ? await loadReviewers(service, property.id) : []

  const revisions = (revisionRows ?? []) as Array<{ revision: number; data: FormData; submitted_at: string; submitted_by_name: string | null }>
  const revisionItems: RevisionItem[] = revisions
    .map((row, index) => ({
      revision: row.revision,
      submittedAt: row.submitted_at,
      submittedBy: row.submitted_by_name,
      changed: index === 0 ? null : changedFields(schema, revisions[index - 1].data, row.data),
    }))
    .reverse()

  const events: SubmissionEvent[] = ((eventRows ?? []) as Array<{ id: string; event_type: string; revision: number; actor_name: string | null; actor_role: string | null; remarks: string | null; created_at: string }>).map((row) => ({
    id: row.id,
    type: row.event_type,
    revision: row.revision,
    by: row.actor_name,
    role: row.actor_role,
    remarks: row.remarks,
    at: row.created_at,
  }))

  // A short summary of the answers for the header (date, floors …), from the first few filled fields
  const summary = schema.fields
    .filter((field) => field.type === 'date' || field.type === 'datetime')
    .map((field) => ({ label: field.label, value: formatFormValue(field, submission.data[field.key]) }))
    .filter((item) => item.value)
    .slice(0, 2)

  return (
    <FormSubmissionClient
      slug={slug}
      submission={{
        id: submission.id,
        name: template.name,
        status: submission.status,
        origin: submission.origin,
        controlNo: submission.control_no,
        revision: submission.revision,
        company: company ? { id: company.id as string, name: company.name as string } : null,
        workOrder: workOrder ? { id: workOrder.id as string, number: workOrder.wo_number as string, title: ((workOrder.fault_description as string | null) ?? '').slice(0, 120) || null } : null,
        requestedBy: submission.requested_by_name,
        requestNote: submission.request_note,
        dueAt: submission.due_at,
        overdue: isOverdue(submission),
        submittedAt: submission.submitted_at,
        firstSubmittedAt: submission.first_submitted_at,
        decidedAt: submission.decided_at,
        decidedBy: submission.decided_by_name,
        decisionRemarks: submission.decision_remarks,
        seenAt: submission.seen_at,
        seenBy: submission.seen_by_name,
        reviewerId: submission.reviewer_id,
      }}
      summary={summary}
      schema={schema}
      values={submission.data}
      files={((fileRows ?? []) as FileRow[]).map(fileForClient)}
      documents={version.required_documents ?? []}
      events={events}
      revisions={revisionItems}
      reviewers={reviewers.map((reviewer) => ({ id: reviewer.id, name: reviewer.full_name }))}
      hasPdf={submission.status !== 'draft' || submission.revision > 0}
      canDecide={canDecide}
      canAssign={canAssign}
      canCancel={canCancel}
      markSeen={member && submission.status === 'pending' && !submission.seen_at}
    />
  )
}
