import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { loadAnnouncementSettings } from '@/lib/announcements/server'
import AnnouncementSettingsClient from './AnnouncementSettingsClient'

interface Props {
  params: Promise<{ slug: string }>
}

/** Settings → Announcement Settings (D35): how tenants may engage with announcements. */
export default async function AnnouncementSettingsPage({ params }: Props) {
  const { slug } = await params
  const { service, property, actor } = await requirePage(slug, 'announcements.view')
  const settings = await loadAnnouncementSettings(service, property.id)

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href={`/${slug}/settings`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Settings
        </Link>
        <h2 className="mt-2 text-xl font-bold text-gray-900">Announcement Settings</h2>
        <p className="mt-0.5 text-sm text-gray-500">
          How tenants can react to and comment on announcements at {property.name}. Each announcement can override the default
          engagement.{' '}
          <Link href={`/${slug}/announcements`} className="font-medium text-green-700 hover:underline">
            Go to Announcements
          </Link>
        </p>
      </div>
      <AnnouncementSettingsClient slug={slug} initial={settings} canEdit={can(actor, 'announcements.manage')} />
    </div>
  )
}
