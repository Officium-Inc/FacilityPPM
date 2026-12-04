import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { renderSubmissionPdf } from '@/lib/forms/pdf-server'
import { authorizeSubmission } from '@/lib/forms/server'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/** The form as a PDF with the property's letterhead (forms.view). `?download=1` saves it instead of opening it. */
export async function GET(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeSubmission(session, slug, id, 'forms.view')
  if (!access.ok) return access.response
  const pdf = await renderSubmissionPdf(session.service, access.submission)
  if (!pdf) return NextResponse.json({ error: 'The PDF could not be created.' }, { status: 500 })

  const disposition = request.nextUrl.searchParams.get('download') === '1' ? 'attachment' : 'inline'
  return new NextResponse(new Uint8Array(pdf.buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${disposition}; filename="${pdf.fileName}"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
