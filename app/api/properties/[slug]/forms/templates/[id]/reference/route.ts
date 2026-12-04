import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { cleanFileName, sniffFile } from '@/lib/file-sniff'
import { loadTemplate } from '@/lib/forms/server'
import { formTemplateFilePrefix, parseStorageUrl } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const MAX_BYTES = 20 * 1024 * 1024

/** Uploads the form's reference PDF (the paper original, downloadable by its users) — forms.manage. */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const template = await loadTemplate(service, access.propertyId, id)
  if (!template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided.' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The PDF is too large. The maximum is 20 MB.' }, { status: 400 })
  const buffer = Buffer.from(await file.arrayBuffer())
  if (sniffFile(buffer, file.name)?.kind !== 'pdf') return NextResponse.json({ error: 'Upload a PDF.' }, { status: 400 })

  const path = `${formTemplateFilePrefix(access.propertyId, id)}${Date.now()}-${crypto.randomUUID()}.pdf`
  const { error: uploadError } = await service.storage.from('receipts').upload(path, buffer, { contentType: 'application/pdf', upsert: false })
  if (uploadError) return NextResponse.json({ error: 'The PDF could not be uploaded.' }, { status: 500 })
  const { data: { publicUrl } } = service.storage.from('receipts').getPublicUrl(path)

  const name = `${cleanFileName(file.name.replace(/\.pdf$/i, ''), 'form')}.pdf`
  const { error } = await service.from('form_templates').update({ reference_pdf_url: publicUrl, reference_pdf_name: name, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) {
    await service.storage.from('receipts').remove([path])
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  const previous = parseStorageUrl(template.reference_pdf_url)?.path
  if (previous) await service.storage.from('receipts').remove([previous])
  return NextResponse.json({ name }, { status: 201 })
}

/** Removes the reference PDF (forms.manage). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'forms.manage')
  if (!access.ok) return access.response
  const template = await loadTemplate(session.service, access.propertyId, id)
  if (!template) return NextResponse.json({ error: 'Form not found.' }, { status: 404 })

  await session.service.from('form_templates').update({ reference_pdf_url: null, reference_pdf_name: null }).eq('id', id)
  const previous = parseStorageUrl(template.reference_pdf_url)?.path
  if (previous) await session.service.storage.from('receipts').remove([previous])
  return NextResponse.json({ success: true })
}
