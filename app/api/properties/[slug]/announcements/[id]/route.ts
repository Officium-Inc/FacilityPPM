import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/authz/guard'
import { logAudit } from '@/lib/audit'
import { parseAnnouncementInput } from '@/lib/announcements/input'
import { authorizeAnnouncement, saveAudience, validateAudience } from '@/lib/announcements/server'
import { isLive } from '@/lib/announcements/visibility'
import { announcementFilePrefix, announcementFileUrl, parseStorageUrl } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string; id: string }>
}

/**
 * Edits an announcement (announcements.manage, D35). Title, text and engagement can change at any time (a live
 * post is marked edited); the audience and channels only until the announcement has been sent out.
 */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { announcement, propertyId, actor } = access
  if (actor.kind !== 'member') return NextResponse.json({ error: 'Only members of the property edit announcements.' }, { status: 403 })

  const body = await request.json().catch(() => null)
  const parsed = parseAnnouncementInput(body, { normalizeImage: (src) => announcementFileUrl(src, propertyId, id) })
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const changesDelivery = parsed.fields.audience_type !== undefined || parsed.fields.channels !== undefined
  if (changesDelivery && announcement.dispatched_at) {
    return NextResponse.json({ error: 'This announcement has already been sent; its audience and channels can no longer change.' }, { status: 409 })
  }
  if (parsed.companyIds || parsed.floorIds) {
    const audienceError = await validateAudience(service, propertyId, parsed.companyIds ?? [], parsed.floorIds ?? [])
    if (audienceError) return NextResponse.json({ error: audienceError }, { status: 400 })
  }

  const now = new Date().toISOString()
  const contentChanged = parsed.fields.title !== undefined || parsed.fields.body !== undefined
  const updates: Record<string, unknown> = { ...parsed.fields, updated_at: now, updated_by: actor.engineerId }
  if (contentChanged && isLive(announcement)) updates.edited_at = now

  let query = service.from('announcements').update(updates).eq('id', id).eq('property_id', propertyId)
  // The audience may change only while nothing was sent (a concurrent dispatch wins)
  if (changesDelivery) query = query.is('dispatched_at', null)
  const { data: updated, error } = await query.select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!updated?.length) return NextResponse.json({ error: 'This announcement was sent meanwhile; reload the page.' }, { status: 409 })

  if (parsed.companyIds || parsed.floorIds) {
    const saveError = await saveAudience(service, announcement, parsed.companyIds ?? [], parsed.floorIds ?? [])
    if (saveError) return NextResponse.json({ error: saveError }, { status: 500 })
  }

  // Images removed from the text are deleted (their attachment rows and files)
  if (parsed.imageUrls) {
    const { data: images } = await service
      .from('announcement_attachments')
      .select('id, file_url')
      .eq('announcement_id', id)
      .eq('kind', 'image')
    const unused = (images ?? []).filter((image) => !parsed.imageUrls?.includes(image.file_url as string))
    if (unused.length) {
      await service.from('announcement_attachments').delete().in('id', unused.map((image) => image.id as string))
      const paths = unused.map((image) => parseStorageUrl(image.file_url)?.path).filter((path): path is string => Boolean(path))
      if (paths.length) await service.storage.from('receipts').remove(paths)
    }
  }

  if (contentChanged && announcement.status !== 'draft') {
    await logAudit(service, {
      propertyId,
      userId: session.user.id,
      actor,
      action: 'announcement.edited',
      entityType: 'announcement',
      entityId: id,
      metadata: { title: parsed.fields.title ?? announcement.title },
    })
  }

  return NextResponse.json({ success: true })
}

/** Deletes a draft with its files (announcements.manage). Published announcements are archived instead. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, id } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service } = session

  const access = await authorizeAnnouncement(session, slug, id, 'announcements.manage')
  if (!access.ok) return access.response
  const { announcement, propertyId } = access
  if (announcement.status !== 'draft') {
    return NextResponse.json({ error: 'Only drafts can be deleted; archive a published announcement instead.' }, { status: 409 })
  }

  const { data: deleted, error } = await service
    .from('announcements')
    .delete()
    .eq('id', id)
    .eq('property_id', propertyId)
    .eq('status', 'draft')
    .select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!deleted?.length) return NextResponse.json({ error: 'This announcement was published meanwhile.' }, { status: 409 })

  // Files of the draft
  const prefix = announcementFilePrefix(propertyId, id)
  const { data: files } = await service.storage.from('receipts').list(prefix.replace(/\/$/, ''), { limit: 100 })
  if (files?.length) await service.storage.from('receipts').remove(files.map((file) => `${prefix}${file.name}`))

  await logAudit(service, {
    propertyId,
    userId: session.user.id,
    actor: access.actor,
    action: 'announcement.deleted',
    entityType: 'announcement',
    entityId: id,
    metadata: { title: announcement.title },
  })
  return NextResponse.json({ success: true })
}
