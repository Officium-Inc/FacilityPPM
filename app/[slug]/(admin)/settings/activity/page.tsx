import Link from 'next/link'
import { ArrowLeft, History } from 'lucide-react'
import { requirePage } from '@/lib/authz/guard'
import { describeAuditEntry } from '@/lib/provider/audit-labels'
import { formatRoleName } from '@/lib/roles'
import { formatPHTDateTime } from '@/lib/utils'

interface Props {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ before?: string }>
}

const PAGE_SIZE = 50

interface AuditRow {
  id: string
  user_id: string | null
  action: string
  entity_type: string | null
  entity_id: string | null
  metadata: Record<string, unknown> | null
  created_at: string
}

/** The property's audit log (audit.view): administrative and approval actions, newest first. */
export default async function ActivityLogPage({ params, searchParams }: Props) {
  const { slug } = await params
  const { before } = await searchParams
  const { service, property } = await requirePage(slug, 'audit.view')

  const cursor = before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : null
  let query = service
    .from('audit_log')
    .select('id, user_id, action, entity_type, entity_id, metadata, created_at')
    .eq('property_id', property.id)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE + 1)
  if (cursor) query = query.lt('created_at', cursor)
  const { data, error } = await query
  if (error) console.error('[activity] failed to load the audit log:', error.message)

  const rows = ((data ?? []) as AuditRow[]).slice(0, PAGE_SIZE)
  const hasMore = (data?.length ?? 0) > PAGE_SIZE

  // Names of the members who acted (older entries carry only the user id)
  const userIds = [...new Set(rows.map((row) => row.user_id).filter((id): id is string => Boolean(id)))]
  const { data: memberRows } = userIds.length
    ? await service.from('engineers').select('user_id, full_name').eq('property_id', property.id).in('user_id', userIds)
    : { data: [] as Array<{ user_id: string; full_name: string }> }
  const nameByUser = new Map((memberRows ?? []).map((row) => [row.user_id as string, row.full_name as string]))

  function actorOf(row: AuditRow) {
    const metadata = row.metadata ?? {}
    const name = typeof metadata.actor_name === 'string' ? metadata.actor_name : row.user_id ? nameByUser.get(row.user_id) : null
    const role = typeof metadata.actor_role === 'string' ? formatRoleName(metadata.actor_role) : null
    if (metadata.actor_role === 'provider') return 'Platform Admin'
    return [name, role].filter(Boolean).join(' · ') || 'System'
  }

  function entityLink(row: AuditRow) {
    if (row.entity_type === 'tenant_company' && row.entity_id) return `/${slug}/companies/${row.entity_id}`
    if (row.entity_type === 'work_order' && row.entity_id) return `/${slug}/work-orders/${row.entity_id}`
    if (row.entity_type === 'announcement' && row.entity_id && row.action !== 'announcement.deleted') return `/${slug}/announcements/${row.entity_id}`
    if (row.entity_type === 'form_submission' && row.entity_id) return `/${slug}/forms/${row.entity_id}`
    if (row.entity_type === 'form_template' && row.entity_id) return `/${slug}/forms/templates/${row.entity_id}`
    if (row.action.startsWith('structure.')) return `/${slug}/floors`
    return null
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href={`/${slug}/settings`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Settings
        </Link>
        <h2 className="mt-2 text-xl font-bold text-gray-900">Activity Log</h2>
        <p className="mt-0.5 text-sm text-gray-500">Administrative and approval actions at {property.name}, newest first.</p>
      </div>

      <section className="rounded-xl border border-gray-200 bg-white">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            <History className="h-8 w-8 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-medium text-gray-700">{cursor ? 'No earlier activity' : 'No activity recorded yet'}</p>
          </div>
        ) : (
          <ol className="divide-y divide-gray-100">
            {rows.map((row) => {
              const href = entityLink(row)
              const text = describeAuditEntry({ action: row.action, metadata: row.metadata })
              return (
                <li key={row.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <div className="min-w-0 text-sm">
                    {href ? (
                      <Link href={href} className="text-gray-900 hover:text-green-700 hover:underline">{text}</Link>
                    ) : (
                      <p className="text-gray-900">{text}</p>
                    )}
                    <p className="text-xs text-gray-500">{actorOf(row)}</p>
                  </div>
                  <time dateTime={row.created_at} className="shrink-0 text-xs text-gray-400">{formatPHTDateTime(row.created_at)}</time>
                </li>
              )
            })}
          </ol>
        )}
      </section>

      <div className="flex justify-between">
        {cursor ? (
          <Link href={`/${slug}/settings/activity`} className="text-sm font-medium text-gray-500 hover:text-gray-700">
            Newest
          </Link>
        ) : <span />}
        {hasMore && (
          <Link
            href={`/${slug}/settings/activity?before=${encodeURIComponent(rows[rows.length - 1].created_at)}`}
            className="text-sm font-medium text-green-700 hover:underline"
          >
            Older entries
          </Link>
        )}
      </div>
    </div>
  )
}
