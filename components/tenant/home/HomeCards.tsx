import Link from 'next/link'
import { AlertCircle, ArrowRight, CalendarClock, CheckCircle2, ClipboardCheck, ClipboardList, FileSignature, Wallet } from 'lucide-react'
import StatusBadge from '@/components/work-orders/StatusBadge'
import { formatPeso } from '@/lib/costing'
import type { TenantHomeData } from '@/lib/tenant-home'
import { upcomingDateLabel } from '@/lib/tenant-home'
import { cn, formatPHTDateTime } from '@/lib/utils'

/** The Tenant Portal Home's side cards (D35). Server components; each links to the page with the details. */

function Card({
  title,
  icon: Icon,
  href,
  linkLabel = 'View all',
  tone = 'gray',
  children,
  className,
}: {
  title: string
  icon: React.ElementType
  href?: string
  linkLabel?: string
  tone?: 'gray' | 'amber'
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('rounded-xl border bg-white', tone === 'amber' ? 'border-amber-200' : 'border-gray-200', className)}>
      <div className={cn('flex items-center justify-between gap-2 border-b px-4 py-3', tone === 'amber' ? 'border-amber-100 bg-amber-50/60' : 'border-gray-100')}>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900">
          <Icon className={cn('h-4 w-4', tone === 'amber' ? 'text-amber-600' : 'text-gray-400')} aria-hidden="true" />
          {title}
        </h2>
        {href && (
          <Link href={href} className="text-xs font-medium text-green-700 hover:underline">
            {linkLabel}
          </Link>
        )}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm text-gray-500">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" aria-hidden="true" />
      {children}
    </p>
  )
}

export function AttentionCard({ items, className }: { items: TenantHomeData['attention']; className?: string }) {
  return (
    <Card title="Requires your attention" icon={AlertCircle} tone={items.length ? 'amber' : 'gray'} className={className}>
      {items.length === 0 ? (
        <Empty>Nothing needs your action right now.</Empty>
      ) : (
        <ul className="-my-1 divide-y divide-gray-100">
          {items.slice(0, 5).map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="group flex items-start justify-between gap-2 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-gray-900 group-hover:text-green-700">{item.title}</span>
                  <span className="block truncate text-xs text-gray-500">{item.detail}</span>
                </span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-gray-300 group-hover:text-green-700" aria-hidden="true" />
              </Link>
            </li>
          ))}
          {items.length > 5 && <li className="pt-2 text-xs text-gray-500">and {items.length - 5} more</li>}
        </ul>
      )}
    </Card>
  )
}

export function ApprovalsCard({ approvals }: { approvals: TenantHomeData['approvals'] }) {
  const total = approvals.costApprovals + approvals.signOffs
  return (
    <Card title="Pending approvals" icon={ClipboardCheck} href={total ? approvals.href : undefined}>
      {total === 0 ? (
        <Empty>No approvals waiting.</Empty>
      ) : (
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-xs text-gray-500">Cost estimates</dt>
            <dd className="text-xl font-bold text-gray-900">{approvals.costApprovals}</dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">Sign-offs</dt>
            <dd className="text-xl font-bold text-gray-900">{approvals.signOffs}</dd>
          </div>
        </dl>
      )}
    </Card>
  )
}

export function CostsCard({ costs }: { costs: TenantHomeData['costs'] }) {
  return (
    <Card title="Costs for approval" icon={Wallet} href={costs.items.length ? costs.href : undefined}>
      {costs.items.length === 0 ? (
        <Empty>No estimates to approve.</Empty>
      ) : (
        <>
          <p className="text-xl font-bold text-gray-900">{formatPeso(costs.total)}</p>
          <p className="text-xs text-gray-500">
            {costs.items.length} estimate{costs.items.length === 1 ? '' : 's'} waiting for your approval
          </p>
          <ul className="mt-2 space-y-1">
            {costs.items.slice(0, 3).map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="flex items-center justify-between gap-2 text-xs hover:text-green-700">
                  <span className="truncate text-gray-600">{item.number}{item.description ? ` · ${item.description}` : ''}</span>
                  <span className="shrink-0 font-medium text-gray-900">{item.total === null ? '—' : formatPeso(item.total)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

export function ActiveRequestsCard({ active }: { active: TenantHomeData['active'] }) {
  return (
    <Card title="Active service requests" icon={ClipboardList} href={active.href}>
      {active.count === 0 ? (
        <Empty>No open requests.</Empty>
      ) : (
        <>
          <p className="text-xs text-gray-500">
            <span className="text-xl font-bold text-gray-900">{active.count}</span> open
            {active.waiting > 0 && <> · <span className="font-medium text-amber-700">{active.waiting} waiting for you</span></>}
          </p>
          <ul className="mt-2 divide-y divide-gray-100">
            {active.recent.map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="flex items-center justify-between gap-2 py-2 hover:text-green-700">
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-gray-900">{item.number}</span>
                    <span className="block truncate text-xs text-gray-500">{item.description ?? 'No description'}</span>
                  </span>
                  <StatusBadge status={item.status} />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

export function PendingFormsCard({ forms }: { forms: NonNullable<TenantHomeData['forms']> }) {
  const count = forms.actionable.length
  return (
    <Card title="Pending forms" icon={FileSignature} href={forms.href} linkLabel={count || forms.pending ? 'View all' : 'Open forms'}>
      {count === 0 ? (
        <Empty>{forms.pending ? `No forms to fill in. ${forms.pending} waiting for the property's review.` : 'No forms to fill in.'}</Empty>
      ) : (
        <>
          <p className="text-xs text-gray-500">
            <span className="text-xl font-bold text-gray-900">{count}</span> to fill in or revise
            {forms.pending > 0 && <> · {forms.pending} under review</>}
          </p>
          <ul className="mt-2 divide-y divide-gray-100">
            {forms.actionable.slice(0, 4).map((item) => (
              <li key={item.id}>
                <Link href={item.href} className="flex items-center justify-between gap-2 py-2 hover:text-green-700">
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium text-gray-900">{item.name}</span>
                    <span className={cn('block truncate text-xs', item.overdue ? 'font-medium text-red-700' : 'text-gray-500')}>
                      {item.statusLabel}
                      {item.dueAt ? ` · ${item.overdue ? 'overdue' : `due ${formatPHTDateTime(item.dueAt)}`}` : ''}
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-gray-300" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  )
}

export function UpcomingCard({ upcoming }: { upcoming: TenantHomeData['upcoming'] }) {
  return (
    <Card title="Upcoming schedule" icon={CalendarClock}>
      {upcoming.length === 0 ? (
        <p className="text-sm text-gray-500">Nothing scheduled.</p>
      ) : (
        <ul className="space-y-2">
          {upcoming.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="flex gap-3 hover:text-green-700">
                <span className="w-16 shrink-0 text-xs font-semibold text-green-700">{upcomingDateLabel(item.date)}</span>
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-gray-900">{item.label}</span>
                  {item.detail && <span className="block truncate text-xs text-gray-500">{item.detail}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
