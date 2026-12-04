import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { loadTenantFeed } from '@/lib/announcements/feed'
import { commentViewerOf, loadAnnouncementSettings } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A page of the tenant's Home feed (announcements.view at company scope, D35): `?before=<ISO>&beforeId=<uuid>`
 * continues after the last item of the previous page.
 */
export async function GET(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'announcements.view')
  if (!access.ok) return access.response
  const { actor } = access
  if (actor.kind !== 'member' || actor.portal !== 'tenant' || !actor.companyId) {
    return NextResponse.json({ error: 'The feed is for tenant members.' }, { status: 403 })
  }

  const before = request.nextUrl.searchParams.get('before')
  const beforeId = request.nextUrl.searchParams.get('beforeId')
  const cursor = before && beforeId && !Number.isNaN(Date.parse(before)) && UUID.test(beforeId)
    ? { before: new Date(before).toISOString(), beforeId }
    : null

  const settings = await loadAnnouncementSettings(session.service, access.propertyId)
  const page = await loadTenantFeed(
    session.service,
    { actor, viewer: commentViewerOf(actor), settings, propertyId: access.propertyId, companyId: actor.companyId },
    cursor
  )
  return NextResponse.json(page, { headers: { 'Cache-Control': 'private, no-store' } })
}
