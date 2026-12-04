'use client'

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ChevronRight, Eye, FileText, Search } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import BusyButton from '@/components/ui/BusyButton'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type FormOrigin, type FormStatus, type TenantSection } from '@/lib/forms/status'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface TenantFormRow {
  id: string
  name: string
  origin: FormOrigin
  status: FormStatus
  section: TenantSection
  controlNo: string | null
  dueAt: string | null
  overdue: boolean
  workOrder: { id: string; number: string } | null
  requestedBy: string | null
  seen: boolean
  updatedAt: string
}

export interface TenantTemplateRow {
  id: string
  name: string
  description: string | null
  hasReference: boolean
}

type Tab = 'available' | 'requested' | 'drafts' | 'submitted' | 'approved'

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'available', label: 'Available Forms' },
  { key: 'requested', label: 'Requested Forms' },
  { key: 'drafts', label: 'Drafts' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'approved', label: 'Approved' },
]

/** The tenant's Forms module (D38). */
export default function TenantFormsClient({ slug, rows, templates, canSubmit, initialTab }: { slug: string; rows: TenantFormRow[]; templates: TenantTemplateRow[]; canSubmit: boolean; initialTab: Tab }) {
  const router = useProgressRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [query, setQuery] = useState('')
  const [starting, setStarting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const q = query.trim().toLowerCase()

  const inTab = (row: TenantFormRow) =>
    tab === 'submitted' ? row.section === 'submitted' || row.section === 'closed' : row.section === tab
  const visibleRows = rows.filter((row) => inTab(row) && (!q || row.name.toLowerCase().includes(q) || row.controlNo?.toLowerCase().includes(q) || row.workOrder?.number.toLowerCase().includes(q)))
  const visibleTemplates = templates.filter((template) => !q || template.name.toLowerCase().includes(q) || template.description?.toLowerCase().includes(q))
  const count = (key: Tab) => (key === 'available' ? templates.length : rows.filter((row) => (key === 'submitted' ? row.section === 'submitted' || row.section === 'closed' : row.section === key)).length)

  function selectTab(key: Tab) {
    setTab(key)
    window.history.replaceState(null, '', `${window.location.pathname}?tab=${key}`)
  }

  async function start(templateId: string) {
    setStarting(templateId)
    setError(null)
    const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/forms/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setStarting(null)
      setError(data.error ?? 'The form could not be started.')
      return
    }
    router.push(`/${slug}/tenant/forms/${data.submission.id}`)
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-gray-900">Forms</h2>
        <p className="mt-0.5 text-sm text-gray-500">Permits and requests for the property management office, filled in and submitted online.</p>
      </div>

      {error && <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">{error}</p>}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
          {TABS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => selectTab(key)}
              className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === key ? 'border-green-600 text-green-700' : 'border-transparent text-gray-500 hover:text-gray-700')}
            >
              {label}
              <span className={cn('ml-1.5 rounded-full px-1.5 py-0.5 text-xs', key === 'requested' && count(key) > 0 ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600')}>{count(key)}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search forms"
            aria-label="Search forms"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>
      </div>

      {tab === 'available' ? (
        visibleTemplates.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white py-14 text-center">
            <FileText className="h-8 w-8 text-gray-300" aria-hidden="true" />
            <p className="text-sm font-medium text-gray-700">No forms available</p>
            <p className="text-xs text-gray-500">Forms the property management office publishes appear here.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleTemplates.map((template) => (
              <li key={template.id} className="flex flex-col rounded-xl border border-gray-200 bg-white p-5">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-green-50 text-green-700">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-gray-900">{template.name}</h3>
                    {template.description && <p className="mt-1 text-xs text-gray-500">{template.description}</p>}
                  </div>
                </div>
                <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                  <a href={`/api/properties/${encodeURIComponent(slug)}/forms/templates/${template.id}/blank`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-green-700">
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Blank form
                  </a>
                  {canSubmit && (
                    <BusyButton className="rounded-lg bg-green-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-800" busy={starting === template.id} busyLabel="Starting…" disabled={starting !== null} onClick={() => start(template.id)}>
                      Fill in
                    </BusyButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : visibleRows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white py-14 text-center">
          <FileText className="h-8 w-8 text-gray-300" aria-hidden="true" />
          <p className="text-sm font-medium text-gray-700">Nothing here</p>
          <p className="text-xs text-gray-500">
            {tab === 'requested' ? 'Forms the property asks your company for appear here.' : tab === 'drafts' ? 'Forms you start are saved here until you submit them.' : 'Your company’s submitted forms appear here.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
          {visibleRows.map((row) => (
            <li key={row.id}>
              <Link href={`/${slug}/tenant/forms/${row.id}`} className="flex flex-col gap-2 px-5 py-4 hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', FORM_STATUS_STYLES[row.status])}>{FORM_STATUS_LABELS[row.status]}</span>
                    {row.status === 'returned' && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Action needed
                      </span>
                    )}
                    {row.overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span>}
                    <p className="truncate text-sm font-semibold text-gray-900">{row.name}</p>
                  </div>
                  <p className="mt-1 text-xs text-gray-500">
                    {[
                      row.controlNo ? `No. ${row.controlNo}` : null,
                      row.origin === 'requested' ? `Requested${row.requestedBy ? ` by ${row.requestedBy}` : ''}` : 'Started by your company',
                      row.workOrder?.number ? `for ${row.workOrder.number}` : null,
                      row.dueAt ? `due ${formatPHTDateTime(row.dueAt)}` : null,
                      row.status === 'pending' ? (row.seen ? 'Seen by management' : 'Not yet seen') : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-2 text-xs text-gray-400">
                  {formatPHTDateTime(row.updatedAt)}
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
