import Link from 'next/link'
import { Building2, ClipboardList, FileSignature, Layers } from 'lucide-react'
import MonthCalendar from '@/components/dashboard/MonthCalendar'
import NewTenantServiceRequestModal from '@/components/tenant/NewTenantServiceRequestModal'
import TenantHomeFeed from '@/components/tenant/home/TenantHomeFeed'
import HomeAutoRefresh from '@/components/tenant/home/HomeAutoRefresh'
import { ActiveRequestsCard, ApprovalsCard, AttentionCard, CostsCard, PendingFormsCard, UpcomingCard } from '@/components/tenant/home/HomeCards'
import { can } from '@/lib/authz/permissions'
import { loadTenantFeed } from '@/lib/announcements/feed'
import { commentViewerOf, loadAnnouncementSettings } from '@/lib/announcements/server'
import type { FeedPage } from '@/lib/announcements/types'
import { getTenantCompany, getTenantPortalContext, getTenantRequestModalProps } from '@/lib/tenant'
import { loadTenantHome } from '@/lib/tenant-home'
import { tenantRequestsHref } from '@/lib/tenant-requests'

interface Props {
  params: Promise<{ slug: string }>
}

const EMPTY_FEED: FeedPage = { pinned: [], items: [], nextCursor: null }

function greeting() {
  const hour = Number(new Intl.DateTimeFormat('en-PH', { hour: 'numeric', hour12: false, timeZone: 'Asia/Manila' }).format(new Date()))
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
}

/**
 * Tenant Portal Home (D35): the announcement wall in the middle, the tenant's actionable items on the right,
 * the company on the left (wide screens). The default page after signing in.
 */
export default async function TenantHomePage({ params }: Props) {
  const { slug } = await params
  const context = await getTenantPortalContext(slug)
  const { actor, property } = context
  const canReadAnnouncements = can(actor, 'announcements.view') && Boolean(actor.companyId)

  const [home, modalProps, companyContext, feed] = await Promise.all([
    loadTenantHome(context, slug),
    getTenantRequestModalProps(context, slug),
    getTenantCompany(context),
    canReadAnnouncements
      ? loadAnnouncementSettings(context.service, property.id).then((settings) =>
          loadTenantFeed(context.service, {
            actor,
            viewer: commentViewerOf(actor),
            settings,
            propertyId: property.id,
            companyId: actor.companyId as string,
          })
        )
      : Promise.resolve(EMPTY_FEED),
  ])
  const firstName = context.engineer.full_name.split(' ')[0] || context.engineer.full_name

  return (
    <div className="space-y-6">
      <HomeAutoRefresh />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">
            {greeting()}, {firstName}
          </h2>
          <p className="mt-0.5 text-sm text-gray-500">
            {companyContext ? `${companyContext.company.name} at ${property.name}` : property.name}
          </p>
        </div>
        <NewTenantServiceRequestModal {...modalProps} />
      </div>

      {/* Small screens: what needs the tenant comes before the feed */}
      <AttentionCard items={home.attention} className="lg:hidden" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[14rem_minmax(0,1fr)_20rem]">
        <aside className="hidden xl:block" aria-label="Your company">
          <div className="sticky top-0 space-y-4">
            {companyContext && (
              <section className="rounded-xl border border-gray-200 bg-white p-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-50 text-green-700">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="mt-3 text-sm font-semibold text-gray-900">{companyContext.company.name}</p>
                {companyContext.floors.length > 0 && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    {companyContext.floors.map((floor) => floor.label).join(', ')}
                  </p>
                )}
                <nav className="mt-4 space-y-1 border-t border-gray-100 pt-3 text-sm" aria-label="Shortcuts">
                  <Link href={tenantRequestsHref(slug, 'my-requests')} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-gray-600 hover:bg-gray-50 hover:text-green-700">
                    <ClipboardList className="h-4 w-4" aria-hidden="true" /> Service reports
                  </Link>
                  {home.forms && (
                    <Link href={home.forms.href} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-gray-600 hover:bg-gray-50 hover:text-green-700">
                      <FileSignature className="h-4 w-4" aria-hidden="true" /> Forms
                    </Link>
                  )}
                  <Link href={`/${slug}/tenant/company`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-gray-600 hover:bg-gray-50 hover:text-green-700">
                    <Building2 className="h-4 w-4" aria-hidden="true" /> My company
                  </Link>
                </nav>
              </section>
            )}
          </div>
        </aside>

        <section aria-labelledby="feed-title" className="min-w-0">
          <h2 id="feed-title" className="sr-only">Announcements</h2>
          {canReadAnnouncements ? (
            <TenantHomeFeed slug={slug} propertyName={property.name} initial={feed} />
          ) : (
            <p className="rounded-xl border border-gray-200 bg-white px-6 py-10 text-center text-sm text-gray-500">
              Announcements are not available for your role.
            </p>
          )}
        </section>

        <aside className="space-y-4" aria-label="Your overview">
          <AttentionCard items={home.attention} className="hidden lg:block" />
          <ApprovalsCard approvals={home.approvals} />
          <CostsCard costs={home.costs} />
          {home.forms && <PendingFormsCard forms={home.forms} />}
          <ActiveRequestsCard active={home.active} />
          <UpcomingCard upcoming={home.upcoming} />
          <MonthCalendar title="Calendar" events={home.calendar} legend="Days with scheduled work, form deadlines and reservations" />
        </aside>
      </div>
    </div>
  )
}
