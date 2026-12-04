import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseAnnouncementSettings, settingsToRow } from '@/lib/announcements/settings'

interface Params {
  params: Promise<{ slug: string }>
}

/** Saves the property's Announcement Settings (announcements.manage, D35). */
export async function PUT(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const access = await authorizeForSlug(session, slug, 'announcements.manage')
  if (!access.ok) return access.response
  const { actor, propertyId } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property change settings.' }, { status: 403 })

  const parsed = parseAnnouncementSettings(await request.json().catch(() => null))
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { error } = await session.service.from('announcement_settings').upsert(
    { ...settingsToRow(parsed.settings), property_id: propertyId, updated_at: new Date().toISOString(), updated_by: actor.engineerId },
    { onConflict: 'property_id' }
  )
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logAudit(session.service, {
    propertyId,
    userId: session.user.id,
    actor,
    action: 'announcement_settings.updated',
    entityType: 'property',
    entityId: propertyId,
    metadata: { default_mode: parsed.settings.defaultMode },
  })
  return NextResponse.json({ settings: parsed.settings })
}
