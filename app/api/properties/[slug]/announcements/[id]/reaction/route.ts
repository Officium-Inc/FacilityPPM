import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { tenantSetupBlock } from '@/lib/company-profile-server'
import { engagementForClient } from '@/lib/announcements/feed'
import { authorizeAnnouncement } from '@/lib/announcements/server'
import { isReactionType } from '@/lib/announcements/settings'
import { isLive } from '@/lib/announcements/visibility'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Sets or clears the member's reaction (announcements.engage, D35), when the announcement's engagement allows
 * reactions. Body: `{ reaction: 'like' | … | null }`.
 */
export async function PUT(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.engage')
  if (!access.ok) return access.response
  const { actor, announcement, settings, propertyId } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members react to announcements.' }, { status: 403 })
  const blocked = await tenantSetupBlock(service, actor)
  if (blocked) return blocked

  const engagement = engagementForClient(settings, announcement, actor)
  if (!isLive(announcement) || !engagement.reactions) {
    return NextResponse.json({ error: 'Reactions are turned off for this announcement.' }, { status: 403 })
  }

  const body = (await request.json().catch(() => ({}))) as { reaction?: unknown }
  if (body.reaction === null) {
    await service.from('announcement_reactions').delete().eq('announcement_id', id).eq('engineer_id', actor.engineerId)
    return NextResponse.json({ reaction: null })
  }
  if (!isReactionType(body.reaction) || !engagement.reactionTypes.includes(body.reaction)) {
    return NextResponse.json({ error: 'This reaction is not available.' }, { status: 400 })
  }

  const { error } = await service.from('announcement_reactions').upsert(
    {
      announcement_id: id,
      property_id: propertyId,
      engineer_id: actor.engineerId,
      company_id: actor.portal === 'tenant' ? actor.companyId : null,
      reaction: body.reaction,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'announcement_id,engineer_id' }
  )
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ reaction: body.reaction })
}
