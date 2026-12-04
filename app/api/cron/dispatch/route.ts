import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { isValidCronAuthorization } from '@/lib/cron'
import { dispatchDueAnnouncements, sendPendingAnnouncementEmails } from '@/lib/announcements/dispatch'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * The scheduler's endpoint (D36), called every 5 minutes by Supabase pg_cron (supabase/ops/schedule_dispatch.sql):
 * sends out scheduled announcements whose time has come and the pending announcement emails. Machine-only:
 * authenticated by `Authorization: Bearer <CRON_SECRET>`; it only acts on rows that are due.
 */
async function handle(request: NextRequest) {
  // audit-allow: machine endpoint for the scheduler (pg_cron + pg_net); no user session — authenticated by the
  // CRON_SECRET bearer token (constant-time compare) and limited to due announcements and pending emails
  if (!isValidCronAuthorization(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const service = await createServiceClient()
  const announcements = await dispatchDueAnnouncements(service)
  const emails = await sendPendingAnnouncementEmails(service, { maxRecipients: 200 })
  return NextResponse.json({ announcements, emails }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  return handle(request)
}

export async function GET(request: NextRequest) {
  return handle(request)
}
