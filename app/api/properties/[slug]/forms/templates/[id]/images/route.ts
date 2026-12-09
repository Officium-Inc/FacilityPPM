import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { sniffFile } from '@/lib/file-sniff'
import { toFormImagePng } from '@/lib/image-upload'
import { loadTemplate } from '@/lib/forms/server'
import { fileRouteUrl, formTemplateFilePrefix } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const MAX_BYTES = 10 * 1024 * 1024

/**
 * Uploads an image for a document form template (forms.manage, D38). The image is re-encoded as PNG under
 * `form-templates/<property>/<template>/img-…`; the editor puts the returned file-route URL in the document, and
 * the server keeps only images of this template when the draft is saved.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const template = await loadTemplate(service, access.propertyId, id)
  if (!template || template.kind !== 'custom') return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided.' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The image is too large. The maximum is 10 MB.' }, { status: 400 })
  const raw = Buffer.from(await file.arrayBuffer())
  if (sniffFile(raw, file.name)?.kind !== 'image') return NextResponse.json({ error: 'Upload a JPEG, PNG, GIF or WebP image.' }, { status: 400 })

  let png: Buffer
  try {
    png = await toFormImagePng(raw)
  } catch {
    return NextResponse.json({ error: 'The image could not be read.' }, { status: 400 })
  }
  const path = `${formTemplateFilePrefix(access.propertyId, id)}img-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.png`
  const { error } = await service.storage.from('receipts').upload(path, png, { contentType: 'image/png', upsert: false })
  if (error) return NextResponse.json({ error: 'The image could not be uploaded.' }, { status: 500 })
  const { data: { publicUrl } } = service.storage.from('receipts').getPublicUrl(path)
  return NextResponse.json({ url: fileRouteUrl(publicUrl) }, { status: 201 })
}
