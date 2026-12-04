'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import Link from 'next/link'
import { Building2, ChevronRight, Plus, Search, SearchX, Users } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import Modal from '@/components/ui/Modal'
import BusyButton from '@/components/ui/BusyButton'
import { SetupStatusBadge } from '@/components/companies/CompanyProfileView'
import { FORM_INPUT, FormField } from '@/components/companies/CompanyProfileFields'
import { cn } from '@/lib/utils'

export interface CompanyListRow {
  id: string
  name: string
  legalName: string | null
  tin: string | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  isActive: boolean
  floors: Array<{ id: string; label: string }>
  /** Where the company leases now ("12F · 12A"), D39. */
  units: string[]
  users: number
  /** Open service requests / work orders; null when the viewer cannot see work requests. */
  openRequests: number | null
  setupComplete: boolean
  missing: number
}

interface Filters {
  q: string
  status: 'active' | 'inactive' | 'all'
  setup: '' | 'complete' | 'incomplete'
  floor: string
}

interface Props {
  slug: string
  rows: CompanyListRow[]
  floors: Array<{ id: string; label: string }>
  canManage: boolean
  initialFilters: Filters
}

const SELECT = 'rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-green-500'
const PRIMARY = 'rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800'

function matches(row: CompanyListRow, filters: Filters) {
  if (filters.status === 'active' && !row.isActive) return false
  if (filters.status === 'inactive' && row.isActive) return false
  if (filters.setup === 'complete' && !row.setupComplete) return false
  if (filters.setup === 'incomplete' && row.setupComplete) return false
  if (filters.floor && !row.floors.some((floor) => floor.id === filters.floor)) return false
  const q = filters.q.trim().toLowerCase()
  if (!q) return true
  return [row.name, row.legalName, row.tin, row.contactName, row.contactEmail, row.contactPhone]
    .some((value) => value?.toLowerCase().includes(q))
}

export default function CompaniesClient({ slug, rows, floors, canManage, initialFilters }: Props) {
  const router = useProgressRouter()
  const formId = useId()
  const [filters, setFilters] = useState<Filters>(initialFilters)
  const [adding, setAdding] = useState(false)
  const [newCompany, setNewCompany] = useState({ name: '', contactName: '', contactEmail: '', contactPhone: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Keep the filters in the address bar (shareable, kept on reload) without a server round trip
  useEffect(() => {
    const params = new URLSearchParams()
    if (filters.q.trim()) params.set('q', filters.q.trim())
    if (filters.status !== 'active') params.set('status', filters.status)
    if (filters.setup) params.set('setup', filters.setup)
    if (filters.floor) params.set('floor', filters.floor)
    const query = params.toString()
    const url = `${window.location.pathname}${query ? `?${query}` : ''}`
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', url)
  }, [filters])

  const visible = useMemo(() => rows.filter((row) => matches(row, filters)), [rows, filters])
  const incomplete = rows.filter((row) => row.isActive && !row.setupComplete).length
  const hasFilters = Boolean(filters.q || filters.setup || filters.floor || filters.status !== 'active')

  function set<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((current) => ({ ...current, [key]: value }))
  }

  async function createCompany(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newCompany),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setBusy(false)
      setError(data.error ?? 'The company could not be added.')
      return
    }
    router.push(`/${slug}/companies/${data.company.id}`)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Tenant Companies</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            {rows.length} compan{rows.length === 1 ? 'y' : 'ies'}
            {incomplete > 0 && <> · <span className="text-amber-700">{incomplete} still to complete their profile</span></>}
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            className={cn(PRIMARY, 'inline-flex items-center gap-1.5 self-start')}
            onClick={() => {
              setError(null)
              setNewCompany({ name: '', contactName: '', contactEmail: '', contactPhone: '' })
              setAdding(true)
            }}
          >
            <Plus className="h-4 w-4" /> Add company
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[16rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
          <input
            type="search"
            value={filters.q}
            onChange={(event) => set('q', event.target.value)}
            placeholder="Search name, registered name, TIN or contact"
            aria-label="Search companies"
            className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>
        <select className={SELECT} value={filters.status} onChange={(event) => set('status', event.target.value as Filters['status'])} aria-label="Status">
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="all">All statuses</option>
        </select>
        <select className={SELECT} value={filters.setup} onChange={(event) => set('setup', event.target.value as Filters['setup'])} aria-label="Profile">
          <option value="">Any profile</option>
          <option value="complete">Profile complete</option>
          <option value="incomplete">Setup incomplete</option>
        </select>
        {floors.length > 0 && (
          <select className={SELECT} value={filters.floor} onChange={(event) => set('floor', event.target.value)} aria-label="Floor">
            <option value="">All floors</option>
            {floors.map((floor) => (
              <option key={floor.id} value={floor.id}>
                {floor.label}
              </option>
            ))}
          </select>
        )}
        {hasFilters && (
          <button
            type="button"
            className="text-sm font-medium text-gray-500 hover:text-gray-700"
            onClick={() => setFilters({ q: '', status: 'active', setup: '', floor: '' })}
          >
            Clear
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center">
            {rows.length === 0 ? <Building2 className="h-8 w-8 text-gray-300" /> : <SearchX className="h-8 w-8 text-gray-300" />}
            <p className="text-sm font-medium text-gray-700">{rows.length === 0 ? 'No tenant companies yet' : 'No companies match'}</p>
            <p className="text-xs text-gray-500">
              {rows.length === 0
                ? canManage
                  ? 'Add a company, then invite its users from Settings → Members.'
                  : 'Companies added by the property administrators appear here.'
                : 'Try other filters.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                  <th className="px-5 py-3">Company</th>
                  <th className="px-5 py-3">Units</th>
                  <th className="px-5 py-3">Primary contact</th>
                  <th className="px-5 py-3">Users</th>
                  {rows.some((row) => row.openRequests !== null) && <th className="px-5 py-3">Open requests</th>}
                  <th className="px-5 py-3">Profile</th>
                  <th className="px-5 py-3"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visible.map((row) => {
                  const href = `/${slug}/companies/${row.id}`
                  return (
                    <tr key={row.id} className={cn('group cursor-pointer transition-colors hover:bg-gray-50', !row.isActive && 'text-gray-400')} onClick={() => router.push(href)}>
                      <td className="px-5 py-3">
                        <Link href={href} className="font-medium text-gray-900 group-hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                          {row.name}
                        </Link>
                        <div className="text-xs text-gray-500">
                          {row.legalName ?? '—'}
                          {!row.isActive && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 font-medium text-gray-500">Inactive</span>}
                        </div>
                      </td>
                      <td className="max-w-[16rem] px-5 py-3 text-gray-600">{row.units.join(', ') || '—'}</td>
                      <td className="px-5 py-3 text-xs leading-5 text-gray-600">
                        <div className="text-sm text-gray-700">{row.contactName ?? '—'}</div>
                        {row.contactEmail && <div>{row.contactEmail}</div>}
                      </td>
                      <td className="px-5 py-3 text-gray-600">
                        <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" aria-hidden="true" /> {row.users}</span>
                      </td>
                      {row.openRequests !== null && <td className="px-5 py-3 text-gray-600">{row.openRequests}</td>}
                      <td className="px-5 py-3">
                        <SetupStatusBadge complete={row.setupComplete} missingCount={row.setupComplete ? undefined : row.missing} />
                      </td>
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
      </div>

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        dismissible={!busy}
        size="md"
        title="Add tenant company"
        description="The company's representatives complete the rest of the profile when they first sign in, or you can fill it in on the company page."
        footer={
          <>
            <button type="button" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setAdding(false)} disabled={busy}>
              Cancel
            </button>
            <BusyButton type="submit" form={formId} busy={busy} busyLabel="Adding…" className={PRIMARY}>
              Add company
            </BusyButton>
          </>
        }
      >
        <form id={formId} onSubmit={createCompany} className="space-y-4">
          {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <FormField id={`${formId}-name`} label="Company name" required>
            <input id={`${formId}-name`} className={FORM_INPUT} required maxLength={120} value={newCompany.name} onChange={(event) => setNewCompany((value) => ({ ...value, name: event.target.value }))} />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField id={`${formId}-contact`} label="Primary contact">
              <input id={`${formId}-contact`} className={FORM_INPUT} maxLength={120} value={newCompany.contactName} onChange={(event) => setNewCompany((value) => ({ ...value, contactName: event.target.value }))} />
            </FormField>
            <FormField id={`${formId}-email`} label="Contact email">
              <input id={`${formId}-email`} type="email" className={FORM_INPUT} maxLength={254} value={newCompany.contactEmail} onChange={(event) => setNewCompany((value) => ({ ...value, contactEmail: event.target.value }))} />
            </FormField>
            <FormField id={`${formId}-phone`} label="Contact phone">
              <input id={`${formId}-phone`} type="tel" className={FORM_INPUT} maxLength={40} value={newCompany.contactPhone} onChange={(event) => setNewCompany((value) => ({ ...value, contactPhone: event.target.value }))} />
            </FormField>
          </div>
        </form>
      </Modal>
    </div>
  )
}
