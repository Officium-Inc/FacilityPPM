import type { SupabaseClient } from '@supabase/supabase-js'
import { sendAnnouncementEmail } from '@/lib/email'
import { notify, tenantLink } from '@/lib/notifications'
import { loadMembersWithPermission } from '@/lib/property-roles'
import { richTextToEmailHtml } from '@/lib/rich-text/email'
import { phtStartOfDay } from '@/lib/time'
import { ANNOUNCEMENT_COLUMNS, loadAnnouncementSettings, resolveAudienceCompanyIds, type AnnouncementRow } from './server'

/**
 * Delivery of published announcements (D35, D36): the audience snapshot, bell notifications and emails. Run on
 * publish-now and by /api/cron/dispatch (scheduled posts and retries). Every step can be repeated safely.
 */

type Service = SupabaseClient

/** BCC recipients per email. */
export const EMAIL_BATCH_SIZE = 50

/** Announcement emails per day (PHT), across properties: Gmail accounts have a daily sending limit. */
export function dailyEmailCap() {
  const value = Number(process.env.ANNOUNCEMENT_EMAIL_DAILY_CAP)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 400
}

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
}

/**
 * Records the audience of a published announcement (recipients), creates the bell notifications and marks it
 * dispatched. Returns how many members it reached; 0 when it is not due or was already dispatched.
 */
export async function dispatchAnnouncement(service: Service, announcementId: string): Promise<number> {
  const { data } = await service
    .from('announcements')
    .select(`${ANNOUNCEMENT_COLUMNS}, property:properties(slug, name)`)
    .eq('id', announcementId)
    .maybeSingle()
  const row = data as (AnnouncementRow & { property: { slug: string; name: string } | { slug: string; name: string }[] | null }) | null
  if (!row || row.status !== 'published' || row.dispatched_at || !row.publish_at || Date.parse(row.publish_at) > Date.now()) return 0
  const property = Array.isArray(row.property) ? row.property[0] : row.property
  if (!property) return 0

  const settings = await loadAnnouncementSettings(service, row.property_id)
  const companyIds = await resolveAudienceCompanyIds(service, row)
  const members = companyIds.length
    ? await loadMembersWithPermission(service, row.property_id, 'announcements.view', { portal: 'tenant', companyIds })
    : []
  const wantsEmail = row.channels === 'email' || row.channels === 'both'
  const wantsBell = (row.channels === 'portal' || row.channels === 'both') && settings.notifyTenantsOnPublish

  if (members.length) {
    const { error } = await service.from('announcement_recipients').upsert(
      members.map((member) => ({
        announcement_id: row.id,
        property_id: row.property_id,
        engineer_id: member.id,
        company_id: member.company_id,
        email: member.email || null,
        email_wanted: wantsEmail && Boolean(member.email),
      })),
      { onConflict: 'announcement_id,engineer_id', ignoreDuplicates: true }
    )
    if (error) {
      console.error('[announcements] failed to record recipients:', error.message)
      return 0
    }
  }

  if (wantsBell && members.length) {
    await notify(
      service,
      members.map((member) => ({
        propertyId: row.property_id,
        engineerId: member.id,
        type: 'announcement' as const,
        title: `New announcement: ${row.title}`,
        message: row.body_text.slice(0, 160) || `From ${property.name}`,
        link: tenantLink(property.slug, `announcements/${row.id}`),
        dedupeKey: `announcement:${row.id}`,
      }))
    )
    await service
      .from('announcement_recipients')
      .update({ notified_at: new Date().toISOString() })
      .eq('announcement_id', row.id)
      .is('notified_at', null)
  }

  await service.from('announcements').update({ dispatched_at: new Date().toISOString() }).eq('id', row.id).is('dispatched_at', null)
  return members.length
}

/** Claims due announcements (scheduled ones whose time has come, or earlier runs that died) and dispatches them. */
export async function dispatchDueAnnouncements(service: Service, limit = 20) {
  const { data, error } = await service.rpc('claim_due_announcements', { p_limit: limit })
  if (error) {
    console.error('[announcements] failed to claim due announcements:', error.message)
    return { announcements: 0, recipients: 0 }
  }
  let recipients = 0
  const claimed = (data ?? []) as Array<{ id: string }>
  for (const { id } of claimed) recipients += await dispatchAnnouncement(service, id)
  return { announcements: claimed.length, recipients }
}

/** Emails sent today (PHT), to stay under the daily cap. */
async function emailsSentToday(service: Service) {
  const { count } = await service
    .from('announcement_recipients')
    .select('engineer_id', { count: 'exact', head: true })
    .gte('emailed_at', phtStartOfDay())
  return count ?? 0
}

/** Sends pending announcement emails in BCC batches, within the daily cap. Returns how many were sent. */
export async function sendPendingAnnouncementEmails(service: Service, { maxRecipients = 200 }: { maxRecipients?: number } = {}) {
  const room = Math.min(maxRecipients, dailyEmailCap() - (await emailsSentToday(service)))
  if (room <= 0) return { sent: 0, failed: 0 }

  const { data, error } = await service.rpc('claim_announcement_emails', { p_limit: room })
  if (error) {
    console.error('[announcements] failed to claim emails:', error.message)
    return { sent: 0, failed: 0 }
  }
  const claimed = (data ?? []) as Array<{ announcement_id: string; engineer_id: string; email: string }>
  const byAnnouncement = new Map<string, typeof claimed>()
  for (const item of claimed) byAnnouncement.set(item.announcement_id, [...(byAnnouncement.get(item.announcement_id) ?? []), item])

  let sent = 0
  let failed = 0
  for (const [announcementId, recipients] of byAnnouncement) {
    const { data: announcementData } = await service
      .from('announcements')
      .select(`${ANNOUNCEMENT_COLUMNS}, property:properties(slug, name)`)
      .eq('id', announcementId)
      .maybeSingle()
    const announcement = announcementData as (AnnouncementRow & { property: { slug: string; name: string } | { slug: string; name: string }[] | null }) | null
    const property = announcement ? (Array.isArray(announcement.property) ? announcement.property[0] : announcement.property) : null
    if (!announcement || !property) continue
    const { count: attachmentCount } = await service
      .from('announcement_attachments')
      .select('id', { count: 'exact', head: true })
      .eq('announcement_id', announcementId)

    const postUrl = `${appUrl()}${tenantLink(property.slug, `announcements/${announcementId}`)}`
    const bodyHtml = richTextToEmailHtml(announcement.body, postUrl)

    for (let start = 0; start < recipients.length; start += EMAIL_BATCH_SIZE) {
      const batch = recipients.slice(start, start + EMAIL_BATCH_SIZE)
      const engineerIds = batch.map((item) => item.engineer_id)
      try {
        await sendAnnouncementEmail({
          bcc: batch.map((item) => item.email),
          propertyName: property.name,
          title: announcement.title,
          authorName: announcement.author_name,
          bodyHtml,
          bodyText: announcement.body_text,
          postUrl,
          attachmentCount: attachmentCount ?? 0,
        })
        await service
          .from('announcement_recipients')
          .update({ emailed_at: new Date().toISOString(), email_error: null })
          .eq('announcement_id', announcementId)
          .in('engineer_id', engineerIds)
        sent += batch.length
      } catch (sendError) {
        const message = sendError instanceof Error ? sendError.message : 'Email could not be sent'
        console.error('[announcements] email batch failed:', message)
        await service
          .from('announcement_recipients')
          .update({ email_error: message.slice(0, 500) })
          .eq('announcement_id', announcementId)
          .in('engineer_id', engineerIds)
        failed += batch.length
      }
    }
  }
  return { sent, failed }
}
