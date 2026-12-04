import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Mail, MessageSquare, Users } from 'lucide-react'
import RichTextView from '@/components/rich-text/RichTextView'
import AttachmentList from '@/components/announcements/AttachmentList'
import CommentThread from '@/components/announcements/CommentThread'
import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { engagementForClient, loadComments } from '@/lib/announcements/feed'
import {
  bodyForClient,
  commentViewerOf,
  loadAnnouncement,
  loadAnnouncementSettings,
  loadAttachments,
  loadAudienceTargets,
} from '@/lib/announcements/server'
import { engagementModeLabel, reactionInfo } from '@/lib/announcements/settings'
import { AUDIENCE_LABELS, CHANNEL_LABELS, STATUS_LABELS, STATUS_STYLES, displayStatus, isLive } from '@/lib/announcements/visibility'
import { cn, formatPHTDateTime } from '@/lib/utils'
import AnnouncementActions from './AnnouncementActions'

interface Props {
  params: Promise<{ slug: string; id: string }>
}

function Stat({ label, value, detail }: { label: string; value: React.ReactNode; detail?: string }) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-xl font-bold text-gray-900">{value}</p>
      {detail && <p className="text-xs text-gray-500">{detail}</p>}
    </div>
  )
}

/** One announcement for staff (announcements.view, D35): the post, its delivery, readership and comments. */
export default async function AnnouncementPage({ params }: Props) {
  const { slug, id } = await params
  const { service, property, actor } = await requirePage(slug, 'announcements.view')
  const announcement = await loadAnnouncement(service, property.id, id)
  if (!announcement) notFound()

  const settings = await loadAnnouncementSettings(service, property.id)
  const viewer = commentViewerOf(actor)
  const [targets, attachments, comments, { data: recipients }, { data: reads }, { data: reactions }] = await Promise.all([
    loadAudienceTargets(service, [announcement]),
    loadAttachments(service, [id]),
    loadComments(service, announcement, { actor, viewer, settings }),
    service.from('announcement_recipients').select('engineer_id, company_id, notified_at, email_wanted, emailed_at, email_error').eq('announcement_id', id),
    service.from('announcement_reads').select('engineer_id, company_id, first_read_at').eq('announcement_id', id),
    service.from('announcement_reactions').select('reaction').eq('announcement_id', id),
  ])
  const target = targets.get(id)

  const recipientRows = (recipients ?? []) as Array<{ engineer_id: string; company_id: string | null; notified_at: string | null; email_wanted: boolean; emailed_at: string | null; email_error: string | null }>
  const readRows = (reads ?? []) as Array<{ engineer_id: string; company_id: string | null; first_read_at: string }>
  const companyIds = [...new Set([...recipientRows, ...readRows].map((row) => row.company_id).concat(target?.companyIds ?? []).filter((value): value is string => Boolean(value)))]
  const engineerIds = [...new Set([...recipientRows, ...readRows].map((row) => row.engineer_id))]

  const [{ data: companies }, { data: members }, { data: floors }] = await Promise.all([
    companyIds.length ? service.from('tenant_companies').select('id, name').in('id', companyIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    engineerIds.length ? service.from('engineers').select('id, full_name').in('id', engineerIds) : Promise.resolve({ data: [] as Array<{ id: string; full_name: string }> }),
    target?.floorIds.length ? service.from('floors').select('id, label').in('id', target.floorIds) : Promise.resolve({ data: [] as Array<{ id: string; label: string }> }),
  ])
  const companyName = new Map((companies ?? []).map((row) => [row.id as string, row.name as string]))
  const memberName = new Map((members ?? []).map((row) => [row.id as string, row.full_name as string]))
  const readByMember = new Map(readRows.map((row) => [row.engineer_id, row.first_read_at]))

  const status = displayStatus(announcement)
  const emailWanted = recipientRows.filter((row) => row.email_wanted)
  const emailed = emailWanted.filter((row) => row.emailed_at).length
  const emailFailed = emailWanted.filter((row) => !row.emailed_at && row.email_error).length
  const readCount = recipientRows.filter((row) => readByMember.has(row.engineer_id)).length

  // Readership per company
  const perCompany = new Map<string, { name: string; members: Array<{ id: string; name: string; readAt: string | null }> }>()
  for (const row of recipientRows) {
    const key = row.company_id ?? 'none'
    const entry = perCompany.get(key) ?? { name: row.company_id ? companyName.get(row.company_id) ?? 'Unknown company' : 'No company', members: [] }
    entry.members.push({ id: row.engineer_id, name: memberName.get(row.engineer_id) ?? 'Former member', readAt: readByMember.get(row.engineer_id) ?? null })
    perCompany.set(key, entry)
  }
  const companyRows = [...perCompany.values()].sort((a, b) => a.name.localeCompare(b.name))

  const reactionCounts = new Map<string, number>()
  for (const row of (reactions ?? []) as Array<{ reaction: string }>) reactionCounts.set(row.reaction, (reactionCounts.get(row.reaction) ?? 0) + 1)

  const audienceDetail =
    announcement.audience_type === 'companies'
      ? (target?.companyIds ?? []).map((companyId) => companyName.get(companyId) ?? 'Unknown company').join(', ')
      : announcement.audience_type === 'floors'
        ? (floors ?? []).map((floor) => floor.label as string).join(', ')
        : null
  const engagement = engagementForClient(settings, announcement, actor)
  const live = isLive(announcement)
  const canManage = can(actor, 'announcements.manage')

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/announcements`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Announcements
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', STATUS_STYLES[status])}>{STATUS_LABELS[status]}</span>
              {announcement.pinned && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">Pinned</span>}
            </div>
            <h2 className="mt-2 text-xl font-bold text-gray-900">{announcement.title}</h2>
            <p className="mt-1 text-sm text-gray-500">
              {announcement.author_name ? `${announcement.author_name} · ` : ''}
              {status === 'draft'
                ? 'Not published'
                : `${status === 'scheduled' ? 'Goes out' : 'Published'} ${announcement.publish_at ? formatPHTDateTime(announcement.publish_at) : ''}`}
              {announcement.edited_at ? ` · edited ${formatPHTDateTime(announcement.edited_at)}` : ''}
            </p>
          </div>
          {canManage && (
            <AnnouncementActions
              slug={slug}
              id={id}
              status={status}
              pinned={announcement.pinned}
              canUnschedule={status === 'scheduled' && !announcement.dispatched_at}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <article className="rounded-xl border border-gray-200 bg-white p-5">
            <RichTextView doc={bodyForClient(announcement)} />
            {(attachments.get(id) ?? []).some((attachment) => attachment.kind === 'attachment') && (
              <div className="mt-4 border-t border-gray-100 pt-4">
                <AttachmentList attachments={attachments.get(id) ?? []} />
              </div>
            )}
          </article>

          <section className="rounded-xl border border-gray-200 bg-white">
            <div className="flex items-center gap-2 border-b border-gray-100 px-5 py-4">
              <MessageSquare className="h-4 w-4 text-gray-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-gray-900">Comments</h3>
            </div>
            <div className="p-5">
              <CommentThread
                slug={slug}
                announcementId={id}
                initialComments={comments}
                canComment={live && engagement.comments}
                canReply={live && engagement.replies}
              />
            </div>
          </section>
        </div>

        <div className="space-y-4">
          <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
            <h3 className="mb-3 font-semibold text-gray-900">Delivery</h3>
            <dl className="space-y-2">
              <div>
                <dt className="text-xs text-gray-500">Audience</dt>
                <dd className="text-gray-900">{AUDIENCE_LABELS[announcement.audience_type]}</dd>
                {audienceDetail && <dd className="text-xs text-gray-500">{audienceDetail}</dd>}
              </div>
              <div>
                <dt className="text-xs text-gray-500">Sent via</dt>
                <dd className="text-gray-900">{CHANNEL_LABELS[announcement.channels]}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Engagement</dt>
                <dd className="text-gray-900">
                  {engagementModeLabel(announcement.engagement_mode ?? settings.defaultMode)}
                  {!announcement.engagement_mode && <span className="text-gray-500"> (property default)</span>}
                </dd>
              </div>
            </dl>
            {announcement.dispatched_at ? (
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-gray-100 pt-4">
                <Stat label="Recipients" value={recipientRows.length} />
                {announcement.channels !== 'portal' && (
                  <Stat
                    label="Emails sent"
                    value={`${emailed}/${emailWanted.length}`}
                    detail={emailFailed ? `${emailFailed} failed, retrying` : emailed < emailWanted.length ? 'Sending…' : undefined}
                  />
                )}
              </div>
            ) : (
              status !== 'draft' && <p className="mt-4 border-t border-gray-100 pt-4 text-xs text-gray-500">Notifications go out when it is published.</p>
            )}
          </section>

          {announcement.dispatched_at && (
            <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
              <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-900">
                <Users className="h-4 w-4 text-gray-400" aria-hidden="true" /> Readership
              </h3>
              <Stat
                label="Read by"
                value={`${readCount}/${recipientRows.length}`}
                detail={recipientRows.length ? `${Math.round((readCount / recipientRows.length) * 100)}% of the audience` : undefined}
              />
              {companyRows.length > 0 && (
                <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100">
                  {companyRows.map((company) => {
                    const read = company.members.filter((member) => member.readAt).length
                    return (
                      <li key={company.name}>
                        <details className="group py-2">
                          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm">
                            <span className="truncate text-gray-800">{company.name}</span>
                            <span className="shrink-0 text-xs text-gray-500">{read}/{company.members.length} read</span>
                          </summary>
                          <ul className="mt-2 space-y-1 pl-2">
                            {company.members.map((member) => (
                              <li key={member.id} className="flex justify-between gap-2 text-xs">
                                <span className="truncate text-gray-700">{member.name}</span>
                                <span className={member.readAt ? 'text-green-700' : 'text-gray-400'}>{member.readAt ? formatPHTDateTime(member.readAt) : 'Not yet'}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          )}

          {reactionCounts.size > 0 && (
            <section className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
              <h3 className="mb-3 font-semibold text-gray-900">Reactions</h3>
              <ul className="flex flex-wrap gap-2">
                {[...reactionCounts.entries()].map(([type, count]) => (
                  <li key={type} className="rounded-full bg-gray-50 px-3 py-1 text-sm text-gray-700" title={reactionInfo(type)?.label}>
                    <span aria-hidden="true">{reactionInfo(type)?.emoji}</span> {count}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {announcement.channels !== 'portal' && !announcement.dispatched_at && status !== 'draft' && (
            <p className="flex items-start gap-2 rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-500">
              <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Emails are sent within minutes of the publication time.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
