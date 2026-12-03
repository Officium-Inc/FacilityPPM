import { NextRequest, NextResponse } from 'next/server'
import { authorizeForSlug, requireSession } from '@/lib/authz/guard'
import { actorRoleLabel } from '@/lib/authz/actor'
import { parseReportSettingsInput } from '@/lib/report-settings'
import { isMissingReportColumns, logReportSettingsChange, REPORT_MIGRATION_MESSAGE } from '@/lib/report-settings-server'

interface Params {
  params: Promise<{ slug: string }>
}

interface ReportColumns {
  report_title: string | null
  report_subtitle: string | null
  report_hidden_sections: string[] | null
  work_order_terms: string | null
}

/** PATCH: the service report's title, subtitle, optional sections and terms (Settings → Report Settings). */
export async function PATCH(request: NextRequest, { params }: Params) {
  const { slug } = await params
  const session = await requireSession()
  if (!session.ok) return session.response
  const { service, user } = session

  const access = await authorizeForSlug(session, slug, 'property.profile.edit')
  if (!access.ok) return access.response
  const { propertyId, actor } = access

  const parsed = parseReportSettingsInput(await request.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const input = parsed.value

  const { data: before, error: readError } = await service
    .from('properties')
    .select('report_title, report_subtitle, report_hidden_sections, work_order_terms')
    .eq('id', propertyId)
    .maybeSingle<ReportColumns>()
  if (isMissingReportColumns(readError)) return NextResponse.json({ error: REPORT_MIGRATION_MESSAGE }, { status: 409 })
  if (readError || !before) return NextResponse.json({ error: 'Property not found.' }, { status: 404 })

  const { error } = await service
    .from('properties')
    .update({
      report_title: input.title,
      report_subtitle: input.subtitle,
      report_hidden_sections: input.hiddenSections,
      work_order_terms: input.terms,
    })
    .eq('id', propertyId)
  if (isMissingReportColumns(error)) return NextResponse.json({ error: REPORT_MIGRATION_MESSAGE }, { status: 409 })
  if (error) {
    console.error('[report-settings] update failed:', error.message)
    return NextResponse.json({ error: 'Could not save the report settings.' }, { status: 500 })
  }

  const hiddenBefore = before.report_hidden_sections ?? []
  const changed = [
    before.report_title !== input.title ? 'title' : null,
    before.report_subtitle !== input.subtitle ? 'subtitle' : null,
    hiddenBefore.join(',') !== input.hiddenSections.join(',') ? 'sections' : null,
    (before.work_order_terms?.trim() || null) !== input.terms ? 'terms' : null,
  ].filter((field): field is string => field !== null)

  if (changed.length > 0) {
    await logReportSettingsChange(service, {
      propertyId,
      userId: user.id,
      actorRole: actorRoleLabel(actor),
      action: 'property.report_settings_updated',
      metadata: {
        changed,
        title: input.title,
        subtitle: input.subtitle,
        hidden_sections: input.hiddenSections,
      },
    })
  }

  return NextResponse.json({ success: true })
}
