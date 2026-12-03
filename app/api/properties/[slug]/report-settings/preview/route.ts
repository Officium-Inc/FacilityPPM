import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { renderSampleWorkOrderFormPdf } from '@/lib/pdf-render'

interface Params {
  params: Promise<{ slug: string }>
}

/** GET: the property's service report as a PDF with sample data and the saved Report Settings. */
export async function GET(_request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'portal.admin')
  if (!access.ok) return access.response

  const pdf = await renderSampleWorkOrderFormPdf(session.service, access.propertyId)
  if (!pdf) return NextResponse.json({ error: 'Property not found.' }, { status: 404 })

  return new NextResponse(new Uint8Array(pdf.buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${pdf.fileName}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
