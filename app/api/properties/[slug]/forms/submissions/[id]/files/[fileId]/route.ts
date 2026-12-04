import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { authorizeSubmission } from '@/lib/forms/server'
import { canTenantEdit } from '@/lib/forms/status'
import { parseStorageUrl } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string; fileId: string }>
}

/** Removes a supporting document while the form is a draft or returned (forms.submit). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, id, fileId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.submit')
  if (!access.ok) return access.response
  if (!canTenantEdit(access.submission.status)) return NextResponse.json({ error: 'This form can no longer be changed.' }, { status: 409 })

  const { data: deleted, error } = await service
    .from('form_submission_files')
    .delete()
    .eq('id', fileId)
    .eq('submission_id', id)
    .select('file_url')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted?.length) return NextResponse.json({ error: 'File not found.' }, { status: 404 })
  // Files of earlier revisions stay in storage: the revision history links them
  const { count } = await service.from('form_submission_revisions').select('revision', { count: 'exact', head: true }).eq('submission_id', id)
  const path = parseStorageUrl(deleted[0].file_url)?.path
  if (path && !count) await service.storage.from('receipts').remove([path])
  return NextResponse.json({ success: true })
}
