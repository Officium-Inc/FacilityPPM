import { NextRequest, NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { actorRoleLabel } from '@/lib/authz/actor'
import { prepareReportLogo } from '@/lib/image-upload'
import {
  REPORT_LOGO_BUCKET,
  REPORT_LOGO_MAX_BYTES,
  REPORT_LOGO_TYPES,
  reportLogoPath,
  reportLogoStoragePath,
} from '@/lib/report-settings'
import { isMissingReportColumns, logReportSettingsChange, REPORT_MIGRATION_MESSAGE } from '@/lib/report-settings-server'
import { fileRouteUrl } from '@/lib/storage-urls'

interface Params {
  params: Promise<{ slug: string }>
}

type CurrentLogo = { ok: true; url: string | null } | { ok: false; response: NextResponse }

async function loadCurrentLogo(service: SupabaseClient, propertyId: string): Promise<CurrentLogo> {
  const { data, error } = await service
    .from('properties')
    .select('report_logo_url')
    .eq('id', propertyId)
    .maybeSingle<{ report_logo_url: string | null }>()
  if (isMissingReportColumns(error)) {
    return { ok: false, response: NextResponse.json({ error: REPORT_MIGRATION_MESSAGE }, { status: 409 }) }
  }
  if (error || !data) return { ok: false, response: NextResponse.json({ error: 'Property not found.' }, { status: 404 }) }
  return { ok: true, url: data.report_logo_url }
}

/** Replaces the logo only while it is still `expected`, so two editors cannot overwrite each other's change. */
async function swapLogo(service: SupabaseClient, propertyId: string, expected: string | null, next: string | null) {
  const update = service.from('properties').update({ report_logo_url: next }).eq('id', propertyId)
  const { data, error } = await (expected === null ? update.is('report_logo_url', null) : update.eq('report_logo_url', expected)).select('id')
  if (error) {
    console.error('[report-settings/logo] update failed:', error.message)
    return 'error' as const
  }
  return (data ?? []).length > 0 ? ('ok' as const) : ('conflict' as const)
}

/** Deletes a replaced or removed logo file; only files under the property's branding folder. */
async function removeLogoFile(service: SupabaseClient, url: string | null, propertyId: string) {
  const path = reportLogoStoragePath(url, propertyId)
  if (!path) return
  const { error } = await service.storage.from(REPORT_LOGO_BUCKET).remove([path])
  if (error) console.error('[report-settings/logo] failed to delete the old logo:', error.message)
}

const CONFLICT_MESSAGE = 'The logo was changed by someone else. Reload the page and try again.'

/** POST (multipart `file`): uploads the service report logo and uses it right away. */
export async function POST(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service, user } = session

  const access = await authorizeForSlug(session, slug, 'property.profile.edit')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const current = await loadCurrentLogo(service, propertyId)
  if (!current.ok) return current.response

  const formData = await request.formData().catch(() => null)
  const file = formData?.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'No file provided.' }, { status: 400 })
  if (!REPORT_LOGO_TYPES.includes(file.type)) {
    return NextResponse.json({ error: 'The logo must be a PNG, JPG or WebP image.' }, { status: 400 })
  }
  if (file.size > REPORT_LOGO_MAX_BYTES) {
    return NextResponse.json({ error: 'The logo is too large. The maximum is 5 MB.' }, { status: 400 })
  }

  let png: Buffer
  try {
    png = await prepareReportLogo(Buffer.from(await file.arrayBuffer()))
  } catch {
    return NextResponse.json({ error: 'Could not read this image. Use a PNG, JPG or WebP file.' }, { status: 400 })
  }

  const path = reportLogoPath(propertyId, `${Date.now()}-${crypto.randomUUID()}.png`)
  const bucket = service.storage.from(REPORT_LOGO_BUCKET)
  const { error: uploadError } = await bucket.upload(path, png, { contentType: 'image/png', upsert: false })
  if (uploadError) {
    console.error('[report-settings/logo] storage error:', uploadError.message)
    return NextResponse.json({ error: 'Could not upload the logo.' }, { status: 500 })
  }
  const { data: { publicUrl } } = bucket.getPublicUrl(path)

  const result = await swapLogo(service, propertyId, current.url, publicUrl)
  if (result !== 'ok') {
    await bucket.remove([path])
    return result === 'conflict'
      ? NextResponse.json({ error: CONFLICT_MESSAGE }, { status: 409 })
      : NextResponse.json({ error: 'Could not save the logo.' }, { status: 500 })
  }

  await removeLogoFile(service, current.url, propertyId)
  await logReportSettingsChange(service, {
    propertyId,
    userId: user.id,
    actorRole: actorRoleLabel(actor),
    action: 'property.report_logo_updated',
    metadata: { replaced: current.url !== null },
  })

  // The bucket is private: the browser shows the logo through the authenticated file route
  return NextResponse.json({ logoUrl: fileRouteUrl(publicUrl) }, { status: 201 })
}

/** DELETE: removes the service report logo. */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service, user } = session

  const access = await authorizeForSlug(session, slug, 'property.profile.edit')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const current = await loadCurrentLogo(service, propertyId)
  if (!current.ok) return current.response
  if (current.url === null) return NextResponse.json({ logoUrl: null })

  const result = await swapLogo(service, propertyId, current.url, null)
  if (result === 'conflict') return NextResponse.json({ error: CONFLICT_MESSAGE }, { status: 409 })
  if (result === 'error') return NextResponse.json({ error: 'Could not remove the logo.' }, { status: 500 })

  await removeLogoFile(service, current.url, propertyId)
  await logReportSettingsChange(service, {
    propertyId,
    userId: user.id,
    actorRole: actorRoleLabel(actor),
    action: 'property.report_logo_removed',
    metadata: {},
  })

  return NextResponse.json({ logoUrl: null })
}
