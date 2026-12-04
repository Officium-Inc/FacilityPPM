import type { SupabaseClient } from '@supabase/supabase-js'
import { sendFormEmail } from '@/lib/email'
import { notify, staffLink, tenantLink, type NotificationInput } from '@/lib/notifications'
import { loadMembersWithPermission, type MemberOption } from '@/lib/property-roles'
import { formatPHTDateTime } from '@/lib/utils'
import type { SubmissionRow } from './server'
import type { DecisionAction } from './status'

/** Notifications and emails of the tenant forms (D38, D36: one per member and event). Never throw. */

type Service = SupabaseClient

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
}

async function propertyOf(service: Service, propertyId: string) {
  const { data } = await service.from('properties').select('slug, name').eq('id', propertyId).maybeSingle()
  return data ? { slug: data.slug as string, name: data.name as string } : null
}

/** Tenant members of a company who can see its forms. */
export async function companyFormMembers(service: Service, propertyId: string, companyId: string) {
  return loadMembersWithPermission(service, propertyId, 'forms.view', { portal: 'tenant', companyIds: [companyId] })
}

async function email(members: MemberOption[], send: (bcc: string[]) => Promise<void>) {
  const addresses = [...new Set(members.map((member) => member.email).filter(Boolean))]
  for (let start = 0; start < addresses.length; start += 50) {
    try {
      await send(addresses.slice(start, start + 50))
    } catch (error) {
      console.error('[forms] email failed:', error instanceof Error ? error.message : error)
    }
  }
}

/** An engineer asked the company for forms (bell + email to the company's tenant members). */
export async function notifyFormsRequested(
  service: Service,
  input: { propertyId: string; companyId: string; batchId: string; submissions: Array<{ id: string; name: string }>; requesterName: string; workOrderNumber: string | null; dueAt: string | null; note: string | null }
) {
  try {
    const property = await propertyOf(service, input.propertyId)
    if (!property) return
    const members = await companyFormMembers(service, input.propertyId, input.companyId)
    const names = input.submissions.map((item) => item.name).join(', ')
    const link = input.submissions.length === 1 ? tenantLink(property.slug, `forms/${input.submissions[0].id}`) : tenantLink(property.slug, 'forms?tab=requested')
    const due = input.dueAt ? ` Due ${formatPHTDateTime(input.dueAt)}.` : ''
    await notify(
      service,
      members.map((member) => ({
        propertyId: input.propertyId,
        engineerId: member.id,
        type: 'form' as const,
        title: input.submissions.length === 1 ? `Form requested: ${names}` : `${input.submissions.length} forms requested`,
        message: `${input.requesterName} asked for ${names}${input.workOrderNumber ? ` (${input.workOrderNumber})` : ''}.${due}`,
        link,
        dedupeKey: `form-request:${input.batchId}`,
      }))
    )
    await email(members, (bcc) =>
      sendFormEmail({
        bcc,
        propertyName: property.name,
        subject: input.submissions.length === 1 ? `Form requested: ${names}` : 'Forms requested',
        heading: 'The property management office needs forms from your company',
        lines: [
          `${input.requesterName} asked for: ${names}.`,
          ...(input.workOrderNumber ? [`For work order ${input.workOrderNumber}.`] : []),
          ...(input.dueAt ? [`Please submit by ${formatPHTDateTime(input.dueAt)}.`] : []),
        ],
        remarks: input.note,
        buttonLabel: 'Open in the Tenant Portal',
        link: `${appUrl()}${link}`,
      })
    )
  } catch (error) {
    console.error('[forms] notifyFormsRequested failed:', error instanceof Error ? error.message : error)
  }
}

/** A form was submitted or resubmitted: its reviewer (else the property's reviewers) and the requester. */
export async function notifyFormSubmitted(service: Service, submission: SubmissionRow, info: { templateName: string; companyName: string; resubmitted: boolean }) {
  try {
    const property = await propertyOf(service, submission.property_id)
    if (!property) return
    const recipients = new Set<string>()
    if (submission.reviewer_id) recipients.add(submission.reviewer_id)
    else (await loadMembersWithPermission(service, submission.property_id, 'forms.review', { portal: 'staff', scope: 'property' })).forEach((member) => recipients.add(member.id))
    if (submission.requested_by) recipients.add(submission.requested_by)
    const rows: NotificationInput[] = [...recipients].map((engineerId) => ({
      propertyId: submission.property_id,
      engineerId,
      type: 'form',
      title: `${info.resubmitted ? 'Form resubmitted' : 'Form submitted'}: ${info.templateName}`,
      message: `${info.companyName}${submission.control_no ? ` · No. ${submission.control_no}` : ''}`,
      link: staffLink(property.slug, `forms/${submission.id}`),
      dedupeKey: `form-submitted:${submission.id}:${submission.revision}`,
    }))
    await notify(service, rows)
  } catch (error) {
    console.error('[forms] notifyFormSubmitted failed:', error instanceof Error ? error.message : error)
  }
}

const DECISION_TEXT: Record<DecisionAction, { title: string; heading: string; tone: 'green' | 'amber' | 'red' }> = {
  approve: { title: 'Form approved', heading: 'Your form was approved', tone: 'green' },
  return: { title: 'Form returned for revision', heading: 'Your form needs changes', tone: 'amber' },
  reject: { title: 'Form rejected', heading: 'Your form was rejected', tone: 'red' },
}

/** A reviewer decided: the company's tenant members (bell + email). */
export async function notifyFormDecision(
  service: Service,
  submission: SubmissionRow,
  info: { templateName: string; action: DecisionAction; remarks: string | null; reviewerName: string }
) {
  try {
    const property = await propertyOf(service, submission.property_id)
    if (!property) return
    const members = await companyFormMembers(service, submission.property_id, submission.company_id)
    const text = DECISION_TEXT[info.action]
    const link = tenantLink(property.slug, `forms/${submission.id}`)
    await notify(
      service,
      members.map((member) => ({
        propertyId: submission.property_id,
        engineerId: member.id,
        type: 'form' as const,
        title: `${text.title}: ${info.templateName}`,
        message: info.remarks ? `${info.reviewerName}: ${info.remarks.slice(0, 160)}` : `By ${info.reviewerName}`,
        link,
        dedupeKey: `form-decision:${submission.id}:${submission.revision}`,
      }))
    )
    await email(members, (bcc) =>
      sendFormEmail({
        bcc,
        propertyName: property.name,
        subject: `${text.title}: ${info.templateName}`,
        heading: text.heading,
        lines: [`${info.templateName}${submission.control_no ? ` (No. ${submission.control_no})` : ''} — ${info.reviewerName}.`],
        remarks: info.remarks,
        buttonLabel: info.action === 'return' ? 'Revise the form' : 'View the form',
        link: `${appUrl()}${link}`,
        tone: text.tone,
      })
    )
  } catch (error) {
    console.error('[forms] notifyFormDecision failed:', error instanceof Error ? error.message : error)
  }
}

/** A requested form was cancelled. */
export async function notifyFormCancelled(service: Service, submission: SubmissionRow, info: { templateName: string; by: string }) {
  try {
    const property = await propertyOf(service, submission.property_id)
    if (!property) return
    const members = await companyFormMembers(service, submission.property_id, submission.company_id)
    await notify(
      service,
      members.map((member) => ({
        propertyId: submission.property_id,
        engineerId: member.id,
        type: 'form' as const,
        title: `Form request cancelled: ${info.templateName}`,
        message: `${info.by} no longer needs this form.`,
        link: tenantLink(property.slug, `forms/${submission.id}`),
        dedupeKey: `form-cancelled:${submission.id}`,
      }))
    )
  } catch (error) {
    console.error('[forms] notifyFormCancelled failed:', error instanceof Error ? error.message : error)
  }
}

/** A reviewer was assigned. */
export async function notifyReviewerAssigned(service: Service, submission: SubmissionRow, info: { templateName: string; reviewerId: string; by: string }) {
  try {
    const property = await propertyOf(service, submission.property_id)
    if (!property) return
    await notify(service, [
      {
        propertyId: submission.property_id,
        engineerId: info.reviewerId,
        type: 'form',
        title: `Form to review: ${info.templateName}`,
        message: `${info.by} assigned you this form.`,
        link: staffLink(property.slug, `forms/${submission.id}`),
        dedupeKey: `form-assigned:${submission.id}:${info.reviewerId}:${submission.revision}`,
      },
    ])
  } catch (error) {
    console.error('[forms] notifyReviewerAssigned failed:', error instanceof Error ? error.message : error)
  }
}

/**
 * Deadline reminders (cron, D36): forms still waiting on the tenant whose deadline is within 24 hours. Each
 * form is claimed (reminder_sent_at) before it is notified, so a reminder goes out once per deadline.
 */
export async function sendFormDeadlineReminders(service: Service, limit = 100) {
  const soon = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  const { data } = await service
    .from('form_submissions')
    .select('id, property_id, company_id, template_id, revision, due_at, status')
    .in('status', ['draft', 'returned'])
    .not('due_at', 'is', null)
    .is('reminder_sent_at', null)
    .lte('due_at', soon)
    .limit(limit)
  let sent = 0
  for (const row of (data ?? []) as Array<{ id: string; property_id: string; company_id: string; template_id: string; revision: number; due_at: string }>) {
    const { data: claimed } = await service
      .from('form_submissions')
      .update({ reminder_sent_at: new Date().toISOString() })
      .eq('id', row.id)
      .is('reminder_sent_at', null)
      .in('status', ['draft', 'returned'])
      .select('id')
    if (!claimed?.length) continue
    try {
      const [property, { data: template }, members] = await Promise.all([
        propertyOf(service, row.property_id),
        service.from('form_templates').select('name').eq('id', row.template_id).maybeSingle(),
        companyFormMembers(service, row.property_id, row.company_id),
      ])
      if (!property) continue
      const name = (template?.name as string | undefined) ?? 'Form'
      const overdue = Date.parse(row.due_at) < Date.now()
      const link = tenantLink(property.slug, `forms/${row.id}`)
      await notify(
        service,
        members.map((member) => ({
          propertyId: row.property_id,
          engineerId: member.id,
          type: 'form' as const,
          title: `${overdue ? 'Overdue' : 'Due soon'}: ${name}`,
          message: `Please submit by ${formatPHTDateTime(row.due_at)}.`,
          link,
          dedupeKey: `form-due:${row.id}:${row.revision}`,
        }))
      )
      await email(members, (bcc) =>
        sendFormEmail({
          bcc,
          propertyName: property.name,
          subject: `${overdue ? 'Overdue' : 'Reminder'}: ${name}`,
          heading: overdue ? 'A requested form is overdue' : 'A requested form is due soon',
          lines: [`${name} is due ${formatPHTDateTime(row.due_at)}.`],
          buttonLabel: 'Complete the form',
          link: `${appUrl()}${link}`,
          tone: 'amber',
        })
      )
      await service.from('form_submission_events').insert({ submission_id: row.id, property_id: row.property_id, event_type: 'reminder_sent', revision: row.revision })
      sent += 1
    } catch (error) {
      console.error('[forms] reminder failed:', error instanceof Error ? error.message : error)
    }
  }
  return { reminders: sent }
}
