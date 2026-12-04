import { NextRequest, NextResponse } from 'next/server'
import { authorize, requireSession } from '@/lib/authz/guard'
import { actorLog } from '@/lib/authz/actor'
import { can } from '@/lib/authz/permissions'
import { WORK_ORDER_SCOPE_COLUMNS } from '@/lib/authz/records'
import { notifyFormsRequested } from '@/lib/forms/notify'
import { applyPrefill } from '@/lib/forms/schema'
import { isEligibleReviewer, loadPrefillContext, loadTemplate, loadVersion, logFormEvent, type SubmissionRow } from '@/lib/forms/server'
import { logWorkOrderEvent } from '@/lib/work-order-events'

interface Params {
  params: Promise<{ id: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CLOSED = ['completed', 'cancelled']

/**
 * Asks the work order's tenant company for forms (forms.request on the work order, D38). Body:
 * `{ templateIds: string[], instructions?, dueAt?: ISO, reviewerId? }`. Each form becomes a requested draft of the
 * company, linked to the work order; the company's tenants are notified.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const { data: wo } = await service.from('work_orders').select(`${WORK_ORDER_SCOPE_COLUMNS}, wo_number, status`).eq('id', id).maybeSingle()
  if (!wo) return NextResponse.json({ error: 'Work order not found.' }, { status: 404 })
  const access = await authorize(session, 'forms.request', { record: wo })
  if (!access.ok) return access.response
  const { actor } = access
  if (actor.kind !== 'member' || actor.portal !== 'staff') return NextResponse.json({ error: 'Only staff request forms.' }, { status: 403 })
  if (CLOSED.includes(wo.status as string)) return NextResponse.json({ error: 'This work order is closed.' }, { status: 409 })
  if (!wo.company_id) return NextResponse.json({ error: 'This work order has no tenant company to ask.' }, { status: 400 })
  const propertyId = wo.property_id as string
  const companyId = wo.company_id as string

  const body = (await request.json().catch(() => ({}))) as { templateIds?: unknown; instructions?: unknown; dueAt?: unknown; reviewerId?: unknown }
  if (!Array.isArray(body.templateIds) || body.templateIds.length === 0 || body.templateIds.length > 10 || !body.templateIds.every((value) => typeof value === 'string' && UUID.test(value))) {
    return NextResponse.json({ error: 'Choose the forms to request.' }, { status: 400 })
  }
  const instructions = typeof body.instructions === 'string' ? body.instructions.trim().slice(0, 2000) : ''
  let dueAt: string | null = null
  if (body.dueAt !== undefined && body.dueAt !== null && body.dueAt !== '') {
    if (typeof body.dueAt !== 'string' || Number.isNaN(Date.parse(body.dueAt)) || Date.parse(body.dueAt) < Date.now()) {
      return NextResponse.json({ error: 'Choose a deadline in the future.' }, { status: 400 })
    }
    dueAt = new Date(body.dueAt).toISOString()
  }
  let reviewerId: string | null = null
  if (body.reviewerId) {
    if (!(await isEligibleReviewer(service, propertyId, body.reviewerId))) return NextResponse.json({ error: 'Choose a member who can review forms.' }, { status: 400 })
    reviewerId = body.reviewerId as string
  }

  const templates = await Promise.all([...new Set(body.templateIds as string[])].map((templateId) => loadTemplate(service, propertyId, templateId)))
  if (templates.some((template) => !template || !template.is_enabled || template.archived_at || !template.current_version_id)) {
    return NextResponse.json({ error: 'One of the forms is not available.' }, { status: 400 })
  }
  const context = await loadPrefillContext(service, propertyId, companyId, { name: '', email: '', engineerId: null }, wo.wo_number as string)
  // The requester reviews what they asked for when their role can review; otherwise the form's reviewer
  const requesterReviews = can(actor, 'forms.review')
  const batchId = crypto.randomUUID()
  const created: Array<{ id: string; name: string }> = []

  for (const template of templates) {
    if (!template) continue
    const version = await loadVersion(service, template.current_version_id as string)
    if (!version) continue
    const { data: submission, error } = await service
      .from('form_submissions')
      .insert({
        property_id: propertyId,
        company_id: companyId,
        template_id: template.id,
        version_id: version.id,
        origin: 'requested',
        status: 'draft',
        data: applyPrefill(version.schema, context),
        work_order_id: id,
        request_batch_id: batchId,
        requested_by: actor.engineerId,
        requested_by_name: actor.name.slice(0, 120),
        request_note: instructions || null,
        due_at: dueAt,
        reviewer_id: reviewerId ?? template.default_reviewer_id ?? (requesterReviews ? actor.engineerId : null),
        created_by: actor.engineerId,
      })
      .select('id, property_id, revision')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await logFormEvent(service, submission as Pick<SubmissionRow, 'id' | 'property_id' | 'revision'>, { type: 'requested', actor, remarks: instructions || null, metadata: { work_order: wo.wo_number, due_at: dueAt } })
    created.push({ id: submission.id as string, name: template.name })
  }

  await logWorkOrderEvent(service, id, {
    eventType: 'forms_requested',
    step: 'Forms requested',
    ...actorLog(actor),
    reason: instructions || null,
    metadata: { forms: created.map((item) => item.name), due_at: dueAt },
  })
  await notifyFormsRequested(service, {
    propertyId,
    companyId,
    batchId,
    submissions: created,
    requesterName: actor.name,
    workOrderNumber: wo.wo_number as string,
    dueAt,
    note: instructions || null,
  })
  return NextResponse.json({ requested: created }, { status: 201 })
}
