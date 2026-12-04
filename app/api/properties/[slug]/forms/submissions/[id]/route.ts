import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { tenantSetupBlock } from '@/lib/company-profile-server'
import { validateFormData } from '@/lib/forms/schema'
import { authorizeSubmission, loadVersion } from '@/lib/forms/server'
import { canTenantEdit, nextStatus } from '@/lib/forms/status'
import { formFilePrefix } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** Saves the tenant's answers while the form is a draft or returned (forms.submit). Body: `{ data }`. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.submit')
  if (!access.ok) return access.response
  const { submission, actor } = access
  const blocked = await tenantSetupBlock(service, actor)
  if (blocked) return blocked
  if (!canTenantEdit(submission.status)) return NextResponse.json({ error: 'This form can no longer be changed.' }, { status: 409 })

  const version = await loadVersion(service, submission.version_id)
  if (!version) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })
  const body = (await request.json().catch(() => ({}))) as { data?: unknown }
  const { data, errors } = validateFormData(version.schema, body.data, { mode: 'draft', actor: 'tenant', base: submission.data })

  const { data: saved, error } = await service
    .from('form_submissions')
    .update({ data, updated_at: new Date().toISOString() })
    .eq('id', id)
    .in('status', ['draft', 'returned'])
    .eq('revision', submission.revision)
    .select('updated_at')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!saved?.length) return NextResponse.json({ error: 'This form was submitted or changed meanwhile. Reload the page.' }, { status: 409 })
  return NextResponse.json({ savedAt: saved[0].updated_at, errors })
}

/** Discards a draft the tenant started (forms.submit). Requested forms are cancelled by the requester instead. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.submit')
  if (!access.ok) return access.response
  const { submission } = access
  if (nextStatus(submission, 'discard', 'tenant') !== 'deleted') {
    return NextResponse.json({ error: 'Only drafts you started can be deleted.' }, { status: 409 })
  }

  const { data: deleted, error } = await service
    .from('form_submissions')
    .delete()
    .eq('id', id)
    .eq('origin', 'tenant')
    .eq('status', 'draft')
    .select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted?.length) return NextResponse.json({ error: 'This form was submitted meanwhile.' }, { status: 409 })

  const prefix = formFilePrefix(submission.property_id, id)
  const { data: files } = await service.storage.from('receipts').list(prefix.replace(/\/$/, ''), { limit: 100 })
  if (files?.length) await service.storage.from('receipts').remove(files.map((file) => `${prefix}${file.name}`))
  return NextResponse.json({ success: true })
}
