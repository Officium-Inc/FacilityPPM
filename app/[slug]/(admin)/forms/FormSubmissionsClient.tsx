'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, ClipboardList, Eye, EyeOff, Search, SearchX, Settings2 } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type FormOrigin, type FormStatus } from '@/lib/forms/status'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface SubmissionFilters {
  status: FormStatus | ''
  seen: '' | 'seen' | 'unseen'
  company: string
  floor: string
  form: string
  origin: '' | FormOrigin
  reviewer: string
  due: '' | 'overdue' | 'week' | 'set'
  from: string
  to: string
  wo: string
  q: string
}

export interface SubmissionListRow {
  id: string
  form: string
  company: string
  status: FormStatus
  origin: FormOrigin
  controlNo: string | null
  revision: number
  dueAt: string | null
  submittedAt: string | null
  updatedAt: string
  seenAt: string | null
  seenBy: string | null
  unseen: boolean
  overdue: boolean
  reviewer: string | null
  requestedBy: string | null
  workOrder: { id: string; number: string } | null
}

type CountKey = 'total' | 'unseen' | 'pending' | 'approved' | 'returned' | 'rejected' | 'overdue'
type Option = { id: string; label: string }

interface Props {
  slug: string
  rows: SubmissionListRow[]
  counts: Record<CountKey, number>
  total: number
  page: number
  pageSize: number
  filters: SubmissionFilters
  options: { companies: Option[]; floors: Option[]; forms: Option[]; reviewers: Option[] }
  canReview: boolean
  canManageTemplates: boolean
}

const EMPTY: SubmissionFilters = { status: '', seen: '', company: '', floor: '', form: '', origin: '', reviewer: '', due: '', from: '', to: '', wo: '', q: '' }
const SELECT = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500'

const CARDS: Array<{ key: CountKey; label: string; filters: Partial<SubmissionFilters>; tone: string }> = [
  { key: 'total', label: 'All forms', filters: {}, tone: 'text-gray-900' },
  { key: 'unseen', label: 'Not yet seen', filters: { seen: 'unseen' }, tone: 'text-sky-700' },
  { key: 'pending', label: 'Pending review', filters: { status: 'pending' }, tone: 'text-sky-700' },
  { key: 'approved', label: 'Approved', filters: { status: 'approved' }, tone: 'text-green-700' },
  { key: 'returned', label: 'Returned', filters: { status: 'returned' }, tone: 'text-amber-700' },
  { key: 'rejected', label: 'Rejected', filters: { status: 'rejected' }, tone: 'text-red-700' },
  { key: 'overdue', label: 'Overdue', filters: { due: 'overdue' }, tone: 'text-red-700' },
]

function queryOf(filters: SubmissionFilters, page = 1) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `?${query}` : ''
}

function sameFilters(a: SubmissionFilters, b: Partial<SubmissionFilters>) {
  return (Object.keys(EMPTY) as Array<keyof SubmissionFilters>).every((key) => a[key] === (b[key] ?? ''))
}

/** Form Submissions list (D38): filters live in the address bar and are applied on the server. */
export default function FormSubmissionsClient({ slug, rows, counts, total, page, pageSize, filters, options, canReview, canManageTemplates }: Props) {
  const router = useProgressRouter()
  const base = `/${slug}/forms`
  const [search, setSearch] = useState(filters.q)
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const hasFilters = !sameFilters(filters, {})

  useEffect(() => setSearch(filters.q), [filters.q])

  function apply(next: Partial<SubmissionFilters>, replace = false) {
    const merged = replace ? { ...EMPTY, ...next } : { ...filters, ...next }
    router.push(`${base}${queryOf(merged)}`)
  }

  // Search after a pause in typing
  useEffect(() => {
    if (search.trim() === filters.q) return
    const timer = window.setTimeout(() => apply({ q: search.trim() }), 400)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Form Submissions</h2>
          <p className="mt-0.5 text-sm text-gray-500">Tenant forms submitted to the property and forms requested from tenants.</p>
        </div>
        {canManageTemplates && (
          <Link href={`${base}/templates`} className="inline-flex items-center gap-1.5 self-start rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Settings2 className="h-4 w-4" /> Form templates
          </Link>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-7">
        {CARDS.map((card) => {
          const active = card.key !== 'total' && sameFilters(filters, card.filters)
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => apply(card.filters, true)}
              aria-pressed={active}
              className={cn(
                'rounded-xl border bg-white px-4 py-3 text-left transition-colors hover:border-green-600',
                active ? 'border-green-600 ring-1 ring-green-600' : 'border-gray-200'
              )}
            >
              <p className={cn('text-2xl font-bold', counts[card.key] > 0 ? card.tone : 'text-gray-300')}>{counts[card.key]}</p>
              <p className="mt-0.5 text-xs font-medium text-gray-500">{card.label}</p>
            </button>
          )
        })}
      </div>

      <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Control or work order number"
              aria-label="Search by control or work order number"
              className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <select className={SELECT} value={filters.status} onChange={(event) => apply({ status: event.target.value as SubmissionFilters['status'] })} aria-label="Status">
            <option value="">Any status</option>
            {(Object.keys(FORM_STATUS_LABELS) as FormStatus[]).map((status) => (
              <option key={status} value={status}>
                {FORM_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
          <select className={SELECT} value={filters.form} onChange={(event) => apply({ form: event.target.value })} aria-label="Form type">
            <option value="">All forms</option>
            {options.forms.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          <select className={SELECT} value={filters.company} onChange={(event) => apply({ company: event.target.value })} aria-label="Company">
            <option value="">All companies</option>
            {options.companies.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          {options.floors.length > 0 && (
            <select className={SELECT} value={filters.floor} onChange={(event) => apply({ floor: event.target.value })} aria-label="Floor">
              <option value="">All floors</option>
              {options.floors.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select className={SELECT} value={filters.seen} onChange={(event) => apply({ seen: event.target.value as SubmissionFilters['seen'] })} aria-label="Seen">
            <option value="">Seen or not</option>
            <option value="unseen">Not yet seen</option>
            <option value="seen">Seen</option>
          </select>
          <select className={SELECT} value={filters.origin} onChange={(event) => apply({ origin: event.target.value as SubmissionFilters['origin'] })} aria-label="Origin">
            <option value="">Requested or by tenant</option>
            <option value="requested">Requested by staff</option>
            <option value="tenant">Started by the tenant</option>
          </select>
          <select className={SELECT} value={filters.reviewer} onChange={(event) => apply({ reviewer: event.target.value })} aria-label="Reviewer">
            <option value="">Any reviewer</option>
            {canReview && <option value="me">Assigned to me</option>}
            <option value="none">No reviewer</option>
            {options.reviewers.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          <select className={SELECT} value={filters.due} onChange={(event) => apply({ due: event.target.value as SubmissionFilters['due'] })} aria-label="Deadline">
            <option value="">Any deadline</option>
            <option value="overdue">Overdue</option>
            <option value="week">Due within 7 days</option>
            <option value="set">Has a deadline</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-gray-600">
            Submitted
            <input type="date" className={SELECT} value={filters.from} max={filters.to || undefined} onChange={(event) => apply({ from: event.target.value })} aria-label="Submitted from" />
            <span aria-hidden="true">–</span>
            <input type="date" className={SELECT} value={filters.to} min={filters.from || undefined} onChange={(event) => apply({ to: event.target.value })} aria-label="Submitted to" />
          </label>
          {hasFilters && (
            <button type="button" className="text-sm font-medium text-gray-500 hover:text-gray-700" onClick={() => { setSearch(''); apply({}, true) }}>
              Clear filters
            </button>
          )}
        </div>
        {filters.wo && (
          <p className="text-xs text-gray-500">
            Showing the forms of one work order.{' '}
            <button type="button" className="font-medium text-green-700 hover:underline" onClick={() => apply({ wo: '' })}>
              Show all
            </button>
          </p>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            {hasFilters ? <SearchX className="h-8 w-8 text-gray-300" /> : <ClipboardList className="h-8 w-8 text-gray-300" />}
            <p className="text-sm font-medium text-gray-700">{hasFilters ? 'No forms match' : 'No forms yet'}</p>
            <p className="text-xs text-gray-500">
              {hasFilters ? 'Try other filters.' : 'Forms appear here when tenants submit them or when staff request them from a work order.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  <th className="px-5 py-3">Form</th>
                  <th className="px-5 py-3">Company</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Submitted</th>
                  <th className="px-5 py-3">Deadline</th>
                  <th className="px-5 py-3">Reviewer</th>
                  <th className="px-5 py-3"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((row) => {
                  const href = `${base}/${row.id}`
                  return (
                    <tr key={row.id} className="group cursor-pointer transition-colors hover:bg-gray-50" onClick={() => router.push(href)}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          {row.unseen && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" aria-label="Not yet seen" />}
                          <Link href={href} className="font-medium text-gray-900 group-hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                            {row.form}
                          </Link>
                        </div>
                        <div className="text-xs text-gray-500">
                          {[row.controlNo ? `No. ${row.controlNo}` : null, row.revision > 1 ? `Revision ${row.revision}` : null, row.workOrder?.number, row.origin === 'requested' ? `Requested by ${row.requestedBy ?? 'staff'}` : null]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </div>
                      </td>
                      <td className="px-5 py-3 text-gray-700">{row.company}</td>
                      <td className="px-5 py-3">
                        <span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', FORM_STATUS_STYLES[row.status])}>{FORM_STATUS_LABELS[row.status]}</span>
                        {row.status === 'pending' && (
                          <div className="mt-1 flex items-center gap-1 text-xs text-gray-500" title={row.seenAt ? `Seen ${formatPHTDateTime(row.seenAt)}` : undefined}>
                            {row.seenAt ? <Eye className="h-3 w-3" aria-hidden="true" /> : <EyeOff className="h-3 w-3" aria-hidden="true" />}
                            {row.seenAt ? `Seen by ${row.seenBy ?? 'staff'}` : 'Not yet seen'}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-xs text-gray-600">{row.submittedAt ? formatPHTDateTime(row.submittedAt) : '—'}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-xs">
                        {row.dueAt ? (
                          <span className={row.overdue ? 'font-medium text-red-700' : 'text-gray-600'}>
                            {formatPHTDateTime(row.dueAt)}
                            {row.overdue && <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5">Overdue</span>}
                          </span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-xs text-gray-600">{row.reviewer ?? <span className="text-gray-400">Unassigned</span>}</td>
                      <td className="px-5 py-3 text-right">
                        <ChevronRight className="ml-auto h-4 w-4 text-gray-300 group-hover:text-gray-500" aria-hidden="true" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-100 px-5 py-3 text-sm text-gray-600">
            <span>
              {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}
            </span>
            <div className="flex gap-2">
              <Link
                href={`${base}${queryOf(filters, page - 1)}`}
                aria-disabled={page <= 1}
                className={cn('inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 hover:bg-gray-50', page <= 1 && 'pointer-events-none opacity-40')}
              >
                <ChevronLeft className="h-4 w-4" /> Previous
              </Link>
              <Link
                href={`${base}${queryOf(filters, page + 1)}`}
                aria-disabled={page >= pages}
                className={cn('inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 hover:bg-gray-50', page >= pages && 'pointer-events-none opacity-40')}
              >
                Next <ChevronRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
