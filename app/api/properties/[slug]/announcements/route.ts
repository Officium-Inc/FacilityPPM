import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { parseAnnouncementInput } from '@/lib/announcements/input'
import { ANNOUNCEMENT_COLUMNS, saveAudience, validateAudience } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string }>
}

/**
 * Creates a draft announcement (announcements.manage, D35). The editor creates the draft on its first save or
 * upload; images in the body can only come from the announcement's own uploads, so a new draft has none.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeForSlug(session, slug, 'announcements.manage')
  if (!access.ok) return access.response
  if (access.actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property write announcements.' }, { status: 403 })

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const parsed = parseAnnouncementInput({ title: 'Untitled announcement', ...body }, { normalizeImage: () => null })
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const audienceError = await validateAudience(service, access.propertyId, parsed.companyIds ?? [], parsed.floorIds ?? [])
  if (audienceError) return NextResponse.json({ error: audienceError }, { status: 400 })

  const { data: announcement, error } = await service
    .from('announcements')
    .insert({
      ...parsed.fields,
      property_id: access.propertyId,
      status: 'draft',
      author_name: access.actor.name,
      created_by: access.actor.engineerId,
      updated_by: access.actor.engineerId,
    })
    .select(ANNOUNCEMENT_COLUMNS)
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const audienceSaveError = await saveAudience(service, announcement, parsed.companyIds ?? [], parsed.floorIds ?? [])
  if (audienceSaveError) return NextResponse.json({ error: audienceSaveError }, { status: 500 })

  return NextResponse.json({ announcement: { id: announcement.id } }, { status: 201 })
}
