import { notFound } from 'next/navigation'
import { requirePage } from '@/lib/authz/guard'
import { sortFloors } from '@/lib/structure-labels'
import {
  bodyForClient,
  loadAnnouncement,
  loadAnnouncementSettings,
  loadAttachments,
  loadAudienceTargets,
} from '@/lib/announcements/server'
import { engagementModeLabel } from '@/lib/announcements/settings'
import { displayStatus } from '@/lib/announcements/visibility'
import type { Floor } from '@/types'
import AnnouncementEditor from './AnnouncementEditor'

interface Props {
  params: Promise<{ slug: string; id: string }>
}

/** Write or edit an announcement (announcements.manage, D35). */
export default async function EditAnnouncementPage({ params }: Props) {
  const { slug, id } = await params
  const { service, property } = await requirePage(slug, 'announcements.manage')
  const announcement = await loadAnnouncement(service, property.id, id)
  if (!announcement) notFound()

  const [targets, attachments, settings, { data: companies }, { data: floors }] = await Promise.all([
    loadAudienceTargets(service, [announcement]),
    loadAttachments(service, [id]),
    loadAnnouncementSettings(service, property.id),
    service.from('tenant_companies').select('id, name').eq('property_id', property.id).eq('is_active', true).order('name'),
    service.from('floors').select('*').eq('property_id', property.id),
  ])
  const target = targets.get(id)

  return (
    <AnnouncementEditor
      slug={slug}
      announcement={{
        id,
        title: announcement.title,
        body: bodyForClient(announcement),
        status: displayStatus(announcement),
        publishAt: announcement.publish_at,
        audienceType: announcement.audience_type,
        companyIds: [...(target?.companyIds ?? [])],
        floorIds: [...(target?.floorIds ?? [])],
        channels: announcement.channels,
        engagementMode: announcement.engagement_mode,
        dispatched: Boolean(announcement.dispatched_at),
      }}
      attachments={(attachments.get(id) ?? []).filter((attachment) => attachment.kind === 'attachment')}
      companies={(companies ?? []).map((company) => ({ id: company.id as string, label: company.name as string }))}
      floors={sortFloors((floors ?? []) as Floor[]).map((floor) => ({ id: floor.id, label: floor.label }))}
      defaultModeLabel={engagementModeLabel(settings.defaultMode)}
    />
  )
}
