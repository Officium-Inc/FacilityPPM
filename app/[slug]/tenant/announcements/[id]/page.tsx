import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import AnnouncementCard from '@/components/announcements/AnnouncementCard'
import { can } from '@/lib/authz/permissions'
import { loadComments, toFeedItems } from '@/lib/announcements/feed'
import { commentViewerOf, isVisibleToTenant, loadAnnouncement, loadAnnouncementSettings } from '@/lib/announcements/server'
import { getTenantPortalContext } from '@/lib/tenant'
import AnnouncementSeen from './AnnouncementSeen'

interface Props {
  params: Promise<{ slug: string; id: string }>
}

/** One announcement with its comments (bell and email links open here, D35). */
export default async function TenantAnnouncementPage({ params }: Props) {
  const { slug, id } = await params
  const context = await getTenantPortalContext(slug)
  const { actor, service, property } = context
  if (!can(actor, 'announcements.view') || !actor.companyId) notFound()

  const announcement = await loadAnnouncement(service, property.id, id)
  if (!announcement || !(await isVisibleToTenant(service, actor, announcement))) notFound()

  const settings = await loadAnnouncementSettings(service, property.id)
  const feedContext = { actor, viewer: commentViewerOf(actor), settings }
  const [[item], comments] = await Promise.all([
    toFeedItems(service, [announcement], feedContext),
    loadComments(service, announcement, feedContext),
  ])

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={`/${slug}/tenant`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
        <ArrowLeft className="h-4 w-4" /> Home
      </Link>
      {!item.read && <AnnouncementSeen slug={slug} id={item.id} />}
      <AnnouncementCard slug={slug} item={item} propertyName={property.name} commentsOpen initialComments={comments} linkTitle={false} />
    </div>
  )
}
