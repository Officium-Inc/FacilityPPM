import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { loadAudienceTargets, loadCompanyFloorIds, type AnnouncementRow } from '@/lib/announcements/server'
import { isVisibleToCompany } from '@/lib/announcements/visibility'

interface Params {
  params: Promise<{ slug: string }>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Records that the tenant read announcements (readership, D35). Body: `{ ids: string[] }` (at most 50). */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'announcements.view')
  if (!access.ok) return access.response
  const { actor, propertyId } = access
  // Only the audience's reads count; staff opening a post do not
  if (actor.kind !== 'member' || actor.portal !== 'tenant' || !actor.companyId) return NextResponse.json({ recorded: 0 })

  const body = (await request.json().catch(() => ({}))) as { ids?: unknown }
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((id): id is string => typeof id === 'string' && UUID.test(id)))].slice(0, 50) : []
  if (ids.length === 0) return NextResponse.json({ recorded: 0 })

  const { data } = await service
    .from('announcements')
    .select('id, property_id, status, publish_at, audience_type')
    .eq('property_id', propertyId)
    .in('id', ids)
  const rows = (data ?? []) as Array<Pick<AnnouncementRow, 'id' | 'property_id' | 'status' | 'publish_at' | 'audience_type'>>
  const [targets, floorIds] = await Promise.all([loadAudienceTargets(service, rows), loadCompanyFloorIds(service, propertyId, actor.companyId)])
  const companyId = actor.companyId
  const visible = rows.filter((row) => {
    const target = targets.get(row.id)
    return target && isVisibleToCompany(row, target, companyId, floorIds)
  })
  if (visible.length === 0) return NextResponse.json({ recorded: 0 })

  const now = new Date().toISOString()
  const { error } = await service.from('announcement_reads').upsert(
    visible.map((row) => ({ announcement_id: row.id, property_id: propertyId, engineer_id: actor.engineerId, company_id: companyId, last_read_at: now })),
    { onConflict: 'announcement_id,engineer_id' }
  )
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ recorded: visible.length })
}
