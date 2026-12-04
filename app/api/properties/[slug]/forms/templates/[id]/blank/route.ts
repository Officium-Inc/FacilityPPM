import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { renderBlankTemplatePdf } from '@/lib/forms/pdf-server'
import { isTemplateOfferedTo, loadTemplate } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * The form's current version as a blank PDF with the property's letterhead (forms.view; tenants: forms offered to
 * them). `?draft=1` renders the unpublished draft instead (forms.manage: the template editor's preview).
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'forms.view')
  if (!access.ok) return access.response
  const template = await loadTemplate(session.service, access.propertyId, id)
  const { actor } = access
  const tenant = actor.kind === 'member' && actor.portal === 'tenant'
  if (!template || (tenant && !(actor.companyId && (await isTemplateOfferedTo(session.service, template, actor.companyId))))) {
    return NextResponse.json({ error: 'Form not found.' }, { status: 404 })
  }
  const draft = request.nextUrl.searchParams.get('draft') === '1'
  if (draft && !can(actor, 'forms.manage')) return NextResponse.json({ error: 'Your role cannot preview form drafts.' }, { status: 403 })

  const pdf = await renderBlankTemplatePdf(session.service, template, { draft })
  if (!pdf) {
    return NextResponse.json({ error: draft ? 'The draft has errors. Check the fields.' : 'This form has not been published yet.' }, { status: draft ? 400 : 409 })
  }
  return new NextResponse(new Uint8Array(pdf.buffer), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${pdf.fileName}"`, 'Cache-Control': 'private, no-store' },
  })
}
