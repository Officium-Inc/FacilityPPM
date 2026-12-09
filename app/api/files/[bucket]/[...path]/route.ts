import { NextRequest, NextResponse } from 'next/server'
import { authorize, requireSession, type Session } from '@/lib/authz/guard'
import { WORK_ORDER_SCOPE_COLUMNS } from '@/lib/authz/records'
import { fileOwnerFromPath, isFormTemplateImagePath, storedFileUrl, toStorageRef } from '@/lib/storage-urls'
import { isVisibleToTenant, loadAnnouncement } from '@/lib/announcements/server'
import { can } from '@/lib/authz/permissions'
import { FORM_SUBMISSION_SCOPE_COLUMNS, submissionScopeRecord, type SubmissionScopeFields } from '@/lib/authz/records'
import { isTemplateOfferedTo, loadTemplate } from '@/lib/forms/server'
import { isStaffVisibleSubmission, type FormOrigin, type FormStatus } from '@/lib/forms/status'

interface Params {
  params: Promise<{ bucket: string; path: string[] }>
}

/** Signed URLs handed out by this route expire quickly; the route is the durable link. */
const SIGNED_URL_SECONDS = 60

function notFound() {
  return NextResponse.json({ error: 'File not found.' }, { status: 404 })
}

async function authorizeWorkOrderFile(session: Session, workOrderId: string, propertyId: string | null) {
  const { data: wo } = await session.service
    .from('work_orders')
    .select(WORK_ORDER_SCOPE_COLUMNS)
    .eq('id', workOrderId)
    .maybeSingle()
  // A path that names a property must belong to the work order's property
  if (!wo || (propertyId && wo.property_id !== propertyId)) return { ok: false as const, response: notFound() }
  return authorize(session, 'workRequest.view', { record: wo })
}

/**
 * Serves a file from the private storage buckets (migration 023): the caller must be allowed to view the
 * work order the file belongs to (or be the tenant who uploaded a photo for a report not submitted yet, or a
 * member of the property for its report logo, or in the audience of an announcement for its files). Redirects to
 * a short-lived signed URL. Tenant form documents follow their form (D38); a template's reference PDF goes to
 * staff with forms.view and the tenants the form is offered to.
 */
export async function GET(_request: NextRequest, { params }: Params) {
  const { bucket, path } = await params
  const ref = toStorageRef(bucket, (path ?? []).join('/'))
  if (!ref) return notFound()
  const owner = fileOwnerFromPath(ref.path)
  if (!owner) return notFound()

  const session = await requireSession()
  if (!session.ok) return session.response

  // Files that are not images or PDFs are offered as downloads under their original name
  let downloadName: string | undefined

  if (owner.kind === 'workOrder') {
    const access = await authorizeWorkOrderFile(session, owner.workOrderId, owner.propertyId)
    if (!access.ok) return access.response
  } else if (owner.kind === 'propertyBranding') {
    // The logo is printed on every service report of the property: any active member (staff or tenant) may load it
    const staff = await authorize(session, 'portal.admin', { propertyId: owner.propertyId })
    if (!staff.ok) {
      const tenant = await authorize(session, 'portal.tenant', { propertyId: owner.propertyId })
      if (!tenant.ok) return notFound()
    }
  } else if (owner.kind === 'announcement') {
    // Staff with announcements.view; tenants only for announcements they can see (D35). Drafts stay staff-only.
    const access = await authorize(session, 'announcements.view', { propertyId: owner.propertyId })
    if (!access.ok) return notFound()
    const announcement = await loadAnnouncement(session.service, owner.propertyId, owner.announcementId)
    if (!announcement) return notFound()
    if (access.actor.kind === 'member' && access.actor.portal === 'tenant' && !(await isVisibleToTenant(session.service, access.actor, announcement))) {
      return notFound()
    }
    const { data: attachment } = await session.service
      .from('announcement_attachments')
      .select('kind, file_name, mime_type')
      .eq('announcement_id', owner.announcementId)
      .eq('file_url', storedFileUrl(ref))
      .maybeSingle()
    if (!attachment) return notFound()
    const mime = String(attachment.mime_type)
    if (!mime.startsWith('image/') && mime !== 'application/pdf') downloadName = String(attachment.file_name)
  } else if (owner.kind === 'formSubmission') {
    const { data } = await session.service
      .from('form_submissions')
      .select(FORM_SUBMISSION_SCOPE_COLUMNS)
      .eq('id', owner.submissionId)
      .eq('property_id', owner.propertyId)
      .maybeSingle()
    const submission = data as (SubmissionScopeFields & { origin: FormOrigin; status: FormStatus }) | null
    if (!submission) return notFound()
    const access = await authorize(session, 'forms.view', { propertyId: owner.propertyId })
    if (!access.ok || !can(access.actor, 'forms.view', submissionScopeRecord(submission, access.actor))) return notFound()
    const tenant = access.actor.kind === 'member' && access.actor.portal === 'tenant'
    if (!tenant && !isStaffVisibleSubmission(submission)) return notFound()
    // A current document, or one kept in the revision history
    const stored = storedFileUrl(ref)
    const { data: current } = await session.service
      .from('form_submission_files')
      .select('file_name, mime_type')
      .eq('submission_id', owner.submissionId)
      .eq('file_url', stored)
      .maybeSingle()
    let fileName = (current?.file_name as string | undefined) ?? null
    let mime = (current?.mime_type as string | undefined) ?? null
    if (!current) {
      const { data: revision } = await session.service
        .from('form_submission_revisions')
        .select('files')
        .eq('submission_id', owner.submissionId)
        .contains('files', JSON.stringify([{ file_url: stored }]))
        .limit(1)
        .maybeSingle()
      if (!revision) return notFound()
      const entry = ((revision.files ?? []) as Array<{ file_url?: string; file_name?: string }>).find((item) => item.file_url === stored)
      fileName = entry?.file_name ?? null
      mime = fileName?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : null
    }
    if (fileName && !(mime?.startsWith('image/') || mime === 'application/pdf')) downloadName = fileName
  } else if (owner.kind === 'formTemplate') {
    const access = await authorize(session, 'forms.view', { propertyId: owner.propertyId })
    if (!access.ok) return notFound()
    const template = await loadTemplate(session.service, owner.propertyId, owner.templateId)
    // The reference PDF, or an image of a document form (img-*, D38)
    const image = isFormTemplateImagePath(ref.path)
    if (!template || (!image && template.reference_pdf_url !== storedFileUrl(ref))) return notFound()
    const actor = access.actor
    if (actor.kind === 'member' && actor.portal === 'tenant') {
      const companyId = actor.companyId
      if (!companyId) return notFound()
      // Tenants see the images of forms offered to them, or of forms their company has (drafts included)
      const offered = await isTemplateOfferedTo(session.service, template, companyId)
      if (!offered) {
        if (!image) return notFound()
        const { count } = await session.service
          .from('form_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('template_id', template.id)
          .eq('company_id', companyId)
        if (!count) return notFound()
      }
    }
  } else {
    // Once the report is submitted, the photo belongs to its work order.
    // photo_urls is jsonb: pass a JSON array (an array argument would be sent as a Postgres array literal).
    const { data: report } = await session.service
      .from('work_order_reports')
      .select('work_order_id')
      .contains('photo_urls', JSON.stringify([storedFileUrl(ref)]))
      .not('work_order_id', 'is', null)
      .limit(1)
      .maybeSingle()

    if (report) {
      const access = await authorizeWorkOrderFile(session, report.work_order_id as string, owner.propertyId)
      if (!access.ok) return access.response
    } else {
      // Not submitted yet: only the tenant who uploaded it
      if (!owner.memberId) return notFound()
      const access = await authorize(session, 'workRequest.submit', { propertyId: owner.propertyId })
      if (!access.ok) return access.response
      if (access.actor.kind !== 'member' || access.actor.engineerId !== owner.memberId) return notFound()
    }
  }

  const { data, error } = await session.service.storage
    .from(ref.bucket)
    .createSignedUrl(ref.path, SIGNED_URL_SECONDS, downloadName ? { download: downloadName } : undefined)
  if (error || !data?.signedUrl) return notFound()

  const response = NextResponse.redirect(data.signedUrl, 302)
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Referrer-Policy', 'no-referrer')
  return response
}