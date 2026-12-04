import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { tenantSetupBlock } from '@/lib/company-profile-server'
import { cleanFileName, sniffFile } from '@/lib/file-sniff'
import { optimizeImage } from '@/lib/image-upload'
import { authorizeSubmission, FILE_COLUMNS, fileForClient, loadVersion, type FileRow } from '@/lib/forms/server'
import { canTenantEdit } from '@/lib/forms/status'
import { formFilePrefix } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

const MAX_BYTES = 20 * 1024 * 1024

/**
 * Uploads a supporting document for one of the form's requirements (forms.submit) while the form is a draft or
 * returned. Multipart: `file`, `requirementKey`. The type is read from the file's content.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeSubmission(session, slug, id, 'forms.submit')
  if (!access.ok) return access.response
  const { submission, actor, propertyId } = access
  const blocked = await tenantSetupBlock(service, actor)
  if (blocked) return blocked
  if (!canTenantEdit(submission.status)) return NextResponse.json({ error: 'This form can no longer be changed.' }, { status: 409 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  const requirementKey = form?.get('requirementKey')
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided.' }, { status: 400 })
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The file is too large. The maximum is 20 MB.' }, { status: 400 })

  const version = await loadVersion(service, submission.version_id)
  const requirement = version?.required_documents?.find((document) => document.key === requirementKey)
  if (!requirement) return NextResponse.json({ error: 'This form does not ask for that document.' }, { status: 400 })
  const { count } = await service
    .from('form_submission_files')
    .select('id', { count: 'exact', head: true })
    .eq('submission_id', id)
    .eq('requirement_key', requirement.key)
  if ((count ?? 0) >= requirement.maxFiles) return NextResponse.json({ error: `Attach at most ${requirement.maxFiles} file(s) for ${requirement.label}.` }, { status: 409 })

  let buffer: Buffer = Buffer.from(await file.arrayBuffer())
  const sniffed = sniffFile(buffer, file.name)
  const accepted = sniffed && (requirement.accept === 'any' || requirement.accept === sniffed.kind)
  if (!sniffed || !accepted) {
    const expected = { pdf: 'a PDF', image: 'an image', office: 'a Word or Excel file', any: 'a PDF, image, Word or Excel file' }[requirement.accept]
    return NextResponse.json({ error: `Attach ${expected}.` }, { status: 400 })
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

  const path = `${formFilePrefix(propertyId, id)}${Date.now()}-${crypto.randomUUID()}.${ext}`
  const { error: uploadError } = await service.storage.from('receipts').upload(path, buffer, { contentType, upsert: false })
  if (uploadError) return NextResponse.json({ error: 'The file could not be uploaded.' }, { status: 500 })
  const { data: { publicUrl } } = service.storage.from('receipts').getPublicUrl(path)

  const { data: row, error } = await service
    .from('form_submission_files')
    .insert({
      submission_id: id,
      property_id: propertyId,
      requirement_key: requirement.key,
      file_url: publicUrl,
      file_name: `${cleanFileName(file.name.replace(/\.[^.]+$/, ''), 'document')}.${ext}`,
      mime_type: contentType,
      size_bytes: buffer.length,
      uploaded_by: actor.kind === 'member' ? actor.engineerId : null,
    })
    .select(FILE_COLUMNS)
    .single()
  if (error) {
    await service.storage.from('receipts').remove([path])
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  return NextResponse.json({ file: fileForClient(row as FileRow) }, { status: 201 })
}
