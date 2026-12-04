import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { ATTACHMENT_MAX_BYTES, MAX_ATTACHMENTS } from '@/lib/announcements/input'
import { ATTACHMENT_COLUMNS, attachmentForClient, authorizeAnnouncement, type AttachmentRow } from '@/lib/announcements/server'
import { cleanFileName, sniffFile } from '@/lib/file-sniff'
import { optimizeImage } from '@/lib/image-upload'
import { RICH_TEXT_LIMITS } from '@/lib/rich-text/schema'
import { announcementFilePrefix } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const BUCKET = 'receipts'

/**
 * Uploads an image for the announcement's text (`kind=image`) or a file attachment (`kind=attachment`: PDF,
 * image, Word or Excel) — announcements.manage. The type is read from the file's content; images are converted
 * to WebP. Stored under announcements/<property>/<announcement>/.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { propertyId, actor } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property upload files.' }, { status: 403 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  const kind = form?.get('kind') === 'image' ? 'image' : 'attachment'
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided.' }, { status: 400 })
  if (file.size > ATTACHMENT_MAX_BYTES) return NextResponse.json({ error: 'The file is too large. The maximum is 20 MB.' }, { status: 400 })

  const { count } = await service
    .from('announcement_attachments')
    .select('id', { count: 'exact', head: true })
    .eq('announcement_id', id)
    .eq('kind', kind)
  const limit = kind === 'image' ? RICH_TEXT_LIMITS.images : MAX_ATTACHMENTS
  if ((count ?? 0) >= limit) return NextResponse.json({ error: `An announcement can have at most ${limit} ${kind === 'image' ? 'images' : 'attachments'}.` }, { status: 409 })

  let buffer: Buffer = Buffer.from(await file.arrayBuffer())
  const sniffed = sniffFile(buffer, file.name)
  if (!sniffed || (kind === 'image' && sniffed.kind !== 'image')) {
    return NextResponse.json(
      { error: kind === 'image' ? 'Only images (JPG, PNG, WebP, GIF, AVIF) can go in the text.' : 'Attach a PDF, an image, or a Word or Excel file.' },
      { status: 400 }
    )
  }

  let contentType: string = sniffed.mime
  let ext: string = sniffed.ext
  if (sniffed.kind === 'image') {
    try {
      buffer = await optimizeImage(buffer)
      contentType = 'image/webp'
      ext = 'webp'
    } catch {
      return NextResponse.json({ error: 'Could not process this image.' }, { status: 400 })
    }
  }

  const baseName = cleanFileName(file.name.replace(/\.[^.]+$/, ''), kind === 'image' ? 'image' : 'attachment')
  const path = `${announcementFilePrefix(propertyId, id)}${Date.now()}-${crypto.randomUUID()}.${ext}`
  const { error: uploadError } = await service.storage.from(BUCKET).upload(path, buffer, { contentType, upsert: false })
  if (uploadError) {
    console.error('[announcements/attachments] storage error:', uploadError.message)
    return NextResponse.json({ error: 'The file could not be uploaded.' }, { status: 500 })
  }
  const { data: { publicUrl } } = service.storage.from(BUCKET).getPublicUrl(path)

  const { data: row, error } = await service
    .from('announcement_attachments')
    .insert({
      announcement_id: id,
      property_id: propertyId,
      kind,
      file_url: publicUrl,
      file_name: `${baseName}.${ext}`,
      mime_type: contentType,
      size_bytes: buffer.length,
      sort_order: count ?? 0,
      created_by: actor.engineerId,
    })
    .select(ATTACHMENT_COLUMNS)
    .single()
  if (error) {
    await service.storage.from(BUCKET).remove([path])
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ attachment: attachmentForClient(row as AttachmentRow) }, { status: 201 })
}
