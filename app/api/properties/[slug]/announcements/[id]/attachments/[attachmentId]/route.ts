import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { authorizeAnnouncement } from '@/lib/announcements/server'
import { parseStorageUrl } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string; attachmentId: string }>
}

/** Removes an attachment and its file (announcements.manage). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, id, attachmentId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response

  const { data: deleted, error } = await service
    .from('announcement_attachments')
    .delete()
    .eq('id', attachmentId)
    .eq('announcement_id', id)
    .eq('property_id', access.propertyId)
    .select('file_url')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted?.length) return NextResponse.json({ error: 'Attachment not found.' }, { status: 404 })

  const path = parseStorageUrl(deleted[0].file_url)?.path
  if (path) await service.storage.from('receipts').remove([path])
  return NextResponse.json({ success: true })
}
