import { NextRequest, NextResponse } from 'next/server'
import { requireSession, type Session } from '@/lib/authz/guard'
import { engagementForClient, loadComments } from '@/lib/announcements/feed'
import { authorizeAnnouncement } from '@/lib/announcements/server'

interface Params {
  params: Promise<{ slug: string; id: string; commentId: string }>
}

async function loadOwnComment(session: Session, slug: string, id: string, commentId: string) {
  const access = await authorizeAnnouncement(session, slug, id, 'announcements.engage')
  if (!access.ok) return access
  const { data: comment } = await session.service
    .from('announcement_comments')
    .select('id, author_engineer_id, status, deleted_at')
    .eq('id', commentId)
    .eq('announcement_id', id)
    .maybeSingle()
  const engineerId = access.actor.kind === 'member' ? access.actor.engineerId : null
  if (!comment || !engineerId || comment.author_engineer_id !== engineerId || comment.deleted_at) {
    return { ok: false as const, response: NextResponse.json({ error: 'Comment not found.' }, { status: 404 }) }
  }
  return { ...access, comment }
}

/** Edits the caller's own comment, when the settings allow it (announcements.engage). Body: `{ body }`. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug, id, commentId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const result = await loadOwnComment(session, slug, id, commentId)
  if (!result.ok) return result.response
  const engagement = engagementForClient(result.settings, result.announcement, result.actor)
  if (!engagement.editOwn || result.comment.status !== 'visible') {
    return NextResponse.json({ error: 'This comment can no longer be edited.' }, { status: 403 })
  }

  const input = (await request.json().catch(() => ({}))) as { body?: unknown }
  const text = typeof input.body === 'string' ? input.body.trim() : ''
  if (!text) return NextResponse.json({ error: 'Write a comment.' }, { status: 400 })
  if (text.length > 2000) return NextResponse.json({ error: 'Comments are limited to 2000 characters.' }, { status: 400 })

  const { error } = await session.service
    .from('announcement_comments')
    .update({ body: text, edited_at: new Date().toISOString() })
    .eq('id', commentId)
    .eq('status', 'visible')
    .is('deleted_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const comments = await loadComments(session.service, result.announcement, result)
  return NextResponse.json({ comments })
}

/** Deletes the caller's own comment, when the settings allow it (announcements.engage). */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug, id, commentId } = await params
  const session = await requireSession()
  if (!session.ok) return session.response

  const result = await loadOwnComment(session, slug, id, commentId)
  if (!result.ok) return result.response
  const engagement = engagementForClient(result.settings, result.announcement, result.actor)
  if (!engagement.deleteOwn) return NextResponse.json({ error: 'Comments cannot be deleted here.' }, { status: 403 })

  const { error } = await session.service
    .from('announcement_comments')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', commentId)
    .is('deleted_at', null)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const comments = await loadComments(session.service, result.announcement, result)
  return NextResponse.json({ comments })
}
