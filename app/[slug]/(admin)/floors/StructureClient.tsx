'use client'

import { useId, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Layers,
  Link2,
  LogOut,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wand2,
} from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import Modal from '@/components/ui/Modal'
import type { CompanyWithUnits, FloorWithUnits, UnitWithLease } from '@/lib/structure'
import {
  FLOOR_PATTERNS,
  FLOOR_PATTERN_LABELS,
  UNIT_LIMITS,
  UNIT_TYPE_LABELS,
  floorPlanError,
  generateFloorLabels,
  generateUnitLabels,
  isLeasable,
  splitsFloor,
  unitLocation,
  unitPrefix,
  type FloorPattern,
  type FloorPlan,
  type UnitPattern,
} from '@/lib/structure-labels'
import type { UnitType } from '@/types'
import { cn, formatPHT } from '@/lib/utils'

export interface TenantMember {
  id: string
  full_name: string
  email: string
  is_active: boolean
  company_id: string | null
}

interface Props {
  slug: string
  floors: FloorWithUnits[]
  otherUnits: UnitWithLease[]
  companies: CompanyWithUnits[]
  tenantMembers: TenantMember[]
  wording: { singular: string; plural: string; lower: string }
  defaultUnitType: 'suite' | 'residence'
  /** Today (PHT), the default lease start. */
  today: string
  canManageFloors: boolean
  canLease: boolean
  canManageCompanies: boolean
  canInviteMembers: boolean
}

interface PendingConfirm {
  title: string
  message: string
  confirmLabel: string
  run: () => Promise<boolean>
}

type FloorRef = Pick<FloorWithUnits, 'id' | 'label' | 'level' | 'split'>

type Dialog =
  | { kind: 'generate' }
  | { kind: 'floor'; floor: FloorRef | null }
  | { kind: 'units'; floor: FloorRef | null }
  | { kind: 'unit'; unit: UnitWithLease; floorLabel: string | null }
  | { kind: 'lease'; target: { type: 'unit'; unit: UnitWithLease; location: string } | { type: 'floor'; floor: FloorRef } }

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500'
const LABEL = 'mb-1 block text-xs font-medium text-gray-700'
const BUTTON = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50'
const PRIMARY = `${BUTTON} bg-green-700 text-white hover:bg-green-800`
const SECONDARY = `${BUTTON} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50`
const SMALL = 'inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50'
const ICON_BUTTON = 'rounded p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40'

const UNIT_KINDS: Array<Exclude<UnitType, 'whole_floor'>> = ['suite', 'residence', 'common_area']

function TenantChip({ unit }: { unit: UnitWithLease }) {
  if (!isLeasable(unit.unit_type)) return <span className="text-xs text-gray-400">Common area</span>
  if (!unit.company) return <span className="inline-flex rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-500">Vacant</span>
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-green-50 px-2.5 py-0.5 text-xs font-medium text-green-700" title={unit.lease ? `Since ${formatPHT(`${unit.lease.starts_on}T00:00:00+08:00`)}` : undefined}>
      <Building2 className="h-3 w-3" aria-hidden="true" /> {unit.company.name}
    </span>
  )
}

/** Floors & Units (D39): floors → units → leases, generators, and linking tenant users to their company. */
export default function StructureClient({
  slug,
  floors,
  otherUnits,
  companies,
  tenantMembers,
  wording,
  defaultUnitType,
  today,
  canManageFloors,
  canLease,
  canManageCompanies,
  canInviteMembers,
}: Props) {
  const router = useProgressRouter()
  const base = `/api/properties/${encodeURIComponent(slug)}`
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [linkChoice, setLinkChoice] = useState<Record<string, string>>({})

  const activeCompanies = companies.filter((company) => company.is_active)
  const companyName = (id: string | null) => companies.find((company) => company.id === id)?.name ?? null
  const unlinked = tenantMembers.filter((member) => !member.company_id)
  const linked = tenantMembers.filter((member) => member.company_id)

  const stats = useMemo(() => {
    const units = [...floors.flatMap((floor) => floor.units), ...otherUnits].filter((unit) => isLeasable(unit.unit_type))
    return { units: units.length, leased: units.filter((unit) => unit.company).length }
  }, [floors, otherUnits])

  /** Sends a change; on success refreshes the page. Errors go to the open dialog, else to the page banner. */
  async function call(key: string, path: string, method: string, body?: unknown, success?: string) {
    setBusy(key)
    setMessage(null)
    setDialogError(null)
    const res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(null)
    if (!res.ok) {
      const text = data.error ?? 'Something went wrong.'
      if (dialog) setDialogError(text)
      else setMessage({ type: 'error', text })
      return false
    }
    if (success) setMessage({ type: 'success', text: success })
    router.refresh()
    return true
  }

  function open(next: Dialog) {
    setDialogError(null)
    setMessage(null)
    setDialog(next)
  }

  function moveFloor(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= floors.length) return
    const order = floors.map((floor) => floor.id)
    ;[order[index], order[target]] = [order[target], order[index]]
    void call(`move-${floors[index].id}`, `${base}/floors`, 'PATCH', { order })
  }

  function endLease(unit: UnitWithLease, location: string) {
    setPendingConfirm({
      title: 'End lease',
      message: `End ${unit.company?.name ?? 'the tenant'}'s lease of ${location}? The unit becomes vacant; the lease stays in the history.`,
      confirmLabel: 'End lease',
      run: () => call(`end-${unit.id}`, `${base}/units/${unit.id}/lease`, 'DELETE', {}, `Lease of ${location} ended.`),
    })
  }

  function unitActions(unit: UnitWithLease, floorLabel: string | null) {
    const location = unitLocation(floorLabel, unit) ?? unit.label
    return (
      <div className="flex items-center justify-end gap-1">
        {canLease && isLeasable(unit.unit_type) && !unit.company && (
          <button type="button" className={SMALL} onClick={() => open({ kind: 'lease', target: { type: 'unit', unit, location } })}>
            <KeyRound className="h-3.5 w-3.5" /> Lease
          </button>
        )}
        {canLease && unit.company && (
          <button type="button" className={SMALL} disabled={busy === `end-${unit.id}`} onClick={() => endLease(unit, location)}>
            <LogOut className="h-3.5 w-3.5" /> End lease
          </button>
        )}
        {canManageFloors && unit.unit_type !== 'whole_floor' && (
          <>
            <button type="button" className={ICON_BUTTON} title="Edit unit" aria-label={`Edit ${location}`} onClick={() => open({ kind: 'unit', unit, floorLabel })}>
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={`${ICON_BUTTON} hover:text-red-600`}
              title={unit.company ? 'End the lease first' : 'Remove unit'}
              aria-label={`Remove ${location}`}
              disabled={Boolean(unit.company) || busy === `remove-${unit.id}`}
              onClick={() =>
                setPendingConfirm({
                  title: 'Remove unit',
                  message: `Remove ${location}? Units with history (past leases or requests) are kept as retired.`,
                  confirmLabel: 'Remove',
                  run: () => call(`remove-${unit.id}`, `${base}/units/${unit.id}`, 'DELETE', undefined, `${location} removed.`),
                })
              }
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Floors &amp; Units</h2>
          <p className="mt-0.5 text-sm text-gray-500">
            {floors.length} floor{floors.length === 1 ? '' : 's'} · {stats.units} leasable unit{stats.units === 1 ? '' : 's'} · {stats.leased} leased ·{' '}
            {stats.units - stats.leased} vacant
          </p>
        </div>
        {canManageFloors && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECONDARY} onClick={() => open({ kind: 'generate' })}>
              <Wand2 className="h-4 w-4" /> Generate floors
            </button>
            <button type="button" className={PRIMARY} onClick={() => open({ kind: 'floor', floor: null })}>
              <Plus className="h-4 w-4" /> Add floor
            </button>
          </div>
        )}
      </div>

      {message && (
        <div role={message.type === 'error' ? 'alert' : 'status'} className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}>
          {message.text}
        </div>
      )}

      {/* Floors and their units */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center gap-2 border-b border-gray-100 px-5 py-4">
          <Layers className="h-4 w-4 text-gray-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-gray-900">Floors</h3>
          <span className="text-xs text-gray-400">{floors.length}</span>
        </div>
        {floors.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-gray-500">
            No floors yet.
            {canManageFloors && <> Use <span className="font-medium">Generate floors</span> to add a whole building at once.</>}
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {floors.map((floor, index) => {
              const whole = floor.units.find((unit) => unit.unit_type === 'whole_floor')
              const subunits = floor.units.filter((unit) => unit.unit_type !== 'whole_floor')
              const expanded = !collapsed[floor.id]
              const leasable = floor.units.filter((unit) => isLeasable(unit.unit_type))
              const vacant = leasable.filter((unit) => !unit.company)
              return (
                <li key={floor.id}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                    <div className="flex min-w-[12rem] flex-1 items-center gap-2">
                      {subunits.length > 0 ? (
                        <button
                          type="button"
                          className="rounded p-0.5 text-gray-400 hover:text-gray-700"
                          aria-expanded={expanded}
                          aria-label={`${expanded ? 'Hide' : 'Show'} the units of ${floor.label}`}
                          onClick={() => setCollapsed((value) => ({ ...value, [floor.id]: expanded }))}
                        >
                          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      ) : (
                        <span className="w-5" aria-hidden="true" />
                      )}
                      <span className="font-medium text-gray-900">{floor.label}</span>
                      {floor.level !== null && <span className="text-xs text-gray-400">level {floor.level}</span>}
                      <span className="text-xs text-gray-500">
                        {floor.split
                          ? `${leasable.length} unit${leasable.length === 1 ? '' : 's'} · ${vacant.length} vacant`
                          : whole
                            ? 'Whole floor'
                            : 'No units'}
                      </span>
                    </div>
                    {/* An undivided floor is one unit: its tenant shows on the floor's row */}
                    {whole && (
                      <div className="flex items-center gap-2">
                        <TenantChip unit={whole} />
                        {unitActions(whole, floor.label)}
                      </div>
                    )}
                    {!whole && floor.companies.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {floor.companies.map((company) => (
                          <span key={company.id} className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-xs text-green-700">
                            <Building2 className="h-3 w-3" aria-hidden="true" /> {company.name}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      {canLease && floor.split && vacant.length > 0 && (
                        <button type="button" className={SMALL} onClick={() => open({ kind: 'lease', target: { type: 'floor', floor } })}>
                          <KeyRound className="h-3.5 w-3.5" /> Lease whole floor
                        </button>
                      )}
                      {canManageFloors && (
                        <>
                          <button type="button" className={SMALL} onClick={() => open({ kind: 'units', floor })}>
                            <Plus className="h-3.5 w-3.5" /> Units
                          </button>
                          <button type="button" className={ICON_BUTTON} title="Move up" aria-label={`Move ${floor.label} up`} disabled={index === 0 || busy !== null} onClick={() => moveFloor(index, -1)}>
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button type="button" className={ICON_BUTTON} title="Move down" aria-label={`Move ${floor.label} down`} disabled={index === floors.length - 1 || busy !== null} onClick={() => moveFloor(index, 1)}>
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button type="button" className={ICON_BUTTON} title="Rename" aria-label={`Rename ${floor.label}`} onClick={() => open({ kind: 'floor', floor })}>
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            className={`${ICON_BUTTON} hover:text-red-600`}
                            title={floor.companies.length ? 'End the leases first' : 'Delete floor'}
                            aria-label={`Delete ${floor.label}`}
                            disabled={floor.companies.length > 0 || busy === `delete-${floor.id}`}
                            onClick={() =>
                              setPendingConfirm({
                                title: 'Delete floor',
                                message: `Delete ${floor.label} and its units? This cannot be undone.`,
                                confirmLabel: 'Delete',
                                run: () => call(`delete-${floor.id}`, `${base}/floors/${floor.id}`, 'DELETE', undefined, `${floor.label} deleted.`),
                              })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {subunits.length > 0 && expanded && (
                    <ul className="border-t border-gray-50 bg-gray-50/50 pb-2">
                      {subunits.map((unit) => (
                        <li key={unit.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 pl-14 pr-5">
                          <span className="min-w-[8rem] flex-1 text-sm text-gray-800">
                            {unit.label}
                            <span className="ml-2 text-xs text-gray-400">
                              {UNIT_TYPE_LABELS[unit.unit_type]}
                              {unit.area_sqm ? ` · ${Number(unit.area_sqm)} m²` : ''}
                            </span>
                          </span>
                          <TenantChip unit={unit} />
                          {unitActions(unit, floor.label)}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Spaces without a floor: a house, the parking, the grounds */}
      {(otherUnits.length > 0 || canManageFloors) && (
        <section className="rounded-xl border border-gray-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-gray-400" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-gray-900">Spaces without a floor</h3>
              <span className="text-xs text-gray-400">{otherUnits.length}</span>
            </div>
            {canManageFloors && (
              <button type="button" className={SMALL} onClick={() => open({ kind: 'units', floor: null })}>
                <Plus className="h-3.5 w-3.5" /> Add space
              </button>
            )}
          </div>
          {otherUnits.length === 0 ? (
            <p className="px-5 py-6 text-sm text-gray-500">A house, the parking or the grounds can be added here, as a residence, suite or common area.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {otherUnits.map((unit) => (
                <li key={unit.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
                  <span className="min-w-[8rem] flex-1 text-sm font-medium text-gray-900">
                    {unit.label}
                    <span className="ml-2 text-xs font-normal text-gray-400">
                      {UNIT_TYPE_LABELS[unit.unit_type]}
                      {unit.area_sqm ? ` · ${Number(unit.area_sqm)} m²` : ''}
                    </span>
                  </span>
                  <TenantChip unit={unit} />
                  {unitActions(unit, null)}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Occupants (profiles are managed in Tenant Companies, D34) */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-gray-400" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-gray-900">{wording.plural}</h3>
            <span className="text-xs text-gray-400">{companies.length}</span>
          </div>
          <div className="flex items-center gap-2">
            {canInviteMembers && (
              <Link href={`/${slug}/settings?tab=members`} className={SECONDARY}>
                <UserPlus className="h-4 w-4" /> Invite tenant user
              </Link>
            )}
            <Link href={`/${slug}/companies`} className={canManageCompanies ? PRIMARY : SECONDARY}>
              {canManageCompanies ? `Manage ${wording.plural.toLowerCase()}` : `View ${wording.plural.toLowerCase()}`}
            </Link>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                <th className="px-5 py-3">{wording.singular}</th>
                <th className="px-5 py-3">Leased units</th>
                <th className="px-5 py-3">Users</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {companies.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-gray-400">No {wording.plural.toLowerCase()} yet.</td>
                </tr>
              ) : (
                companies.map((company) => (
                  <tr key={company.id} className={company.is_active ? '' : 'bg-gray-50/60 text-gray-400'}>
                    <td className="px-5 py-3">
                      <Link href={`/${slug}/companies/${company.id}`} className="font-medium text-green-700 hover:underline">
                        {company.name}
                      </Link>
                    </td>
                    <td className="max-w-md px-5 py-3 text-gray-600">{company.units.map((unit) => unit.location).join(', ') || '—'}</td>
                    <td className="px-5 py-3 text-gray-600">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" aria-hidden="true" /> {linked.filter((member) => member.company_id === company.id).length}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium', company.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500')}>
                        {company.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tenant users */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center gap-2 border-b border-gray-100 px-5 py-4">
          <Users className="h-4 w-4 text-gray-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-gray-900">Tenant users</h3>
          {unlinked.length > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">{unlinked.length} not linked</span>}
        </div>
        <p className="border-b border-gray-100 px-5 py-3 text-xs text-gray-500">
          Tenant users only see their {wording.lower}&apos;s requests. Users not linked to one cannot submit or view requests. Linking a user also
          attaches the requests they submitted earlier.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                <th className="px-5 py-3">User</th>
                <th className="px-5 py-3">{wording.singular}</th>
                {canManageCompanies && <th className="px-5 py-3 text-right">Link</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {tenantMembers.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-5 py-10 text-center text-gray-400">No tenant users yet.</td>
                </tr>
              ) : (
                [...unlinked, ...linked].map((member) => (
                  <tr key={member.id} className={member.is_active ? '' : 'text-gray-400'}>
                    <td className="px-5 py-3">
                      <div className="font-medium text-gray-900">{member.full_name}</div>
                      <div className="text-xs text-gray-500">
                        {member.email}
                        {member.is_active ? '' : ' · inactive'}
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      {member.company_id ? (
                        <span className="text-gray-700">{companyName(member.company_id) ?? 'Unknown'}</span>
                      ) : (
                        <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">Not linked</span>
                      )}
                    </td>
                    {canManageCompanies && (
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <select
                            className={`${INPUT} max-w-[14rem]`}
                            value={linkChoice[member.id] ?? ''}
                            aria-label={`${wording.singular} for ${member.full_name}`}
                            onChange={(event) => setLinkChoice((choice) => ({ ...choice, [member.id]: event.target.value }))}
                          >
                            <option value="">{member.company_id ? 'Move to…' : 'Select…'}</option>
                            {activeCompanies
                              .filter((company) => company.id !== member.company_id)
                              .map((company) => (
                                <option key={company.id} value={company.id}>{company.name}</option>
                              ))}
                          </select>
                          <button
                            type="button"
                            className={SECONDARY}
                            disabled={!linkChoice[member.id] || busy === `link-${member.id}`}
                            onClick={async () => {
                              const companyId = linkChoice[member.id]
                              const ok = await call(`link-${member.id}`, `${base}/companies/${companyId}/members`, 'POST', { engineerId: member.id }, `${member.full_name} linked to ${companyName(companyId)}.`)
                              if (ok) setLinkChoice((choice) => ({ ...choice, [member.id]: '' }))
                            }}
                          >
                            <Link2 className="h-4 w-4" /> Link
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {dialog?.kind === 'generate' && (
        <GenerateFloorsDialog
          busy={busy === 'generate'}
          error={dialogError}
          existing={floors.map((floor) => floor.label.toLowerCase())}
          onClose={() => setDialog(null)}
          onSubmit={async (plan) => {
            const ok = await call('generate', `${base}/floors/generate`, 'POST', plan, 'Floors added.')
            if (ok) setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'floor' && (
        <FloorDialog
          floor={dialog.floor}
          busy={busy === 'floor'}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            const ok = dialog.floor
              ? await call('floor', `${base}/floors/${dialog.floor.id}`, 'PATCH', values, 'Floor updated.')
              : await call('floor', `${base}/floors`, 'POST', values, 'Floor added.')
            if (ok) setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'units' && (
        <UnitsDialog
          floor={dialog.floor}
          defaultUnitType={defaultUnitType}
          wholeFloorLeasedTo={dialog.floor ? floors.find((floor) => floor.id === dialog.floor?.id)?.units.find((unit) => unit.unit_type === 'whole_floor')?.company?.name ?? null : null}
          busy={busy === 'units'}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            const ok = await call('units', `${base}/units`, 'POST', { ...values, floorId: dialog.floor?.id ?? null }, `${values.labels.length === 1 ? 'Unit' : `${values.labels.length} units`} added.`)
            if (ok) setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'unit' && (
        <EditUnitDialog
          unit={dialog.unit}
          floorLabel={dialog.floorLabel}
          busy={busy === 'unit'}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            const ok = await call('unit', `${base}/units/${dialog.unit.id}`, 'PATCH', values, 'Unit updated.')
            if (ok) setDialog(null)
          }}
        />
      )}
      {dialog?.kind === 'lease' && (
        <LeaseDialog
          title={dialog.target.type === 'unit' ? `Lease ${dialog.target.location}` : `Lease all of ${dialog.target.floor.label}`}
          description={
            dialog.target.type === 'unit'
              ? `Choose the ${wording.lower} that leases this unit.`
              : `Every vacant unit on ${dialog.target.floor.label} is leased to the ${wording.lower}. Units another tenant leases stop it.`
          }
          companies={activeCompanies.map((company) => ({ id: company.id, name: company.name }))}
          wording={wording}
          today={today}
          busy={busy === 'lease'}
          error={dialogError}
          onClose={() => setDialog(null)}
          onSubmit={async (values) => {
            const target = dialog.target
            const path = target.type === 'unit' ? `${base}/units/${target.unit.id}/lease` : `${base}/floors/${target.floor.id}/lease`
            const ok = await call('lease', path, 'POST', values, `Leased to ${companyName(values.companyId)}.`)
            if (ok) setDialog(null)
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        danger
        onConfirm={() => {
          const action = pendingConfirm
          setPendingConfirm(null)
          void action?.run()
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  )
}

// ── Dialogs ─────────────────────────────────────────────────────────────────

function DialogError({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
      {error}
    </p>
  )
}

function DialogFooter({ formId, busy, busyLabel, label, onClose }: { formId: string; busy: boolean; busyLabel: string; label: string; onClose: () => void }) {
  return (
    <>
      <button type="button" className={SECONDARY} onClick={onClose} disabled={busy}>
        Cancel
      </button>
      <BusyButton type="submit" form={formId} busy={busy} busyLabel={busyLabel} className={PRIMARY}>
        {label}
      </BusyButton>
    </>
  )
}

function GenerateFloorsDialog({
  busy,
  error,
  existing,
  onClose,
  onSubmit,
}: {
  busy: boolean
  error: string | null
  existing: string[]
  onClose: () => void
  onSubmit: (plan: FloorPlan) => void
}) {
  const formId = useId()
  const [plan, setPlan] = useState({ basements: '0', groundLabel: 'Ground Floor', from: '2', to: '10', pattern: 'nF' as FloorPattern, skip: '' })
  const parsed: FloorPlan = {
    basements: Number(plan.basements) || 0,
    groundLabel: plan.groundLabel,
    from: Number(plan.from) || 0,
    to: Number(plan.to) || 0,
    pattern: plan.pattern,
    skip: plan.skip
      .split(/[\s,]+/)
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0),
  }
  const problem = floorPlanError(parsed)
  const preview = problem ? [] : generateFloorLabels(parsed)
  const fresh = preview.filter((floor) => !existing.includes(floor.label.toLowerCase()))
  const shown = fresh.length > 12 ? [...fresh.slice(0, 6).map((floor) => floor.label), '…', ...fresh.slice(-4).map((floor) => floor.label)] : fresh.map((floor) => floor.label)

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      size="md"
      title="Generate floors"
      description="Add a building's floors in one step. Each floor starts as one unit (the whole floor); divide it into suites later."
      footer={<DialogFooter formId={formId} busy={busy} busyLabel="Adding…" label={fresh.length ? `Add ${fresh.length} floor${fresh.length === 1 ? '' : 's'}` : 'Add floors'} onClose={onClose} />}
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!problem && fresh.length) onSubmit(parsed)
        }}
      >
        <DialogError error={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-basements`} className={LABEL}>Basements</label>
            <input id={`${formId}-basements`} type="number" min={0} max={20} className={INPUT} value={plan.basements} onChange={(event) => setPlan({ ...plan, basements: event.target.value })} />
          </div>
          <div>
            <label htmlFor={`${formId}-ground`} className={LABEL}>Ground floor name <span className="font-normal text-gray-400">(empty: none)</span></label>
            <input id={`${formId}-ground`} className={INPUT} maxLength={60} value={plan.groundLabel} onChange={(event) => setPlan({ ...plan, groundLabel: event.target.value })} />
          </div>
          <div>
            <label htmlFor={`${formId}-from`} className={LABEL}>Numbered floors from</label>
            <input id={`${formId}-from`} type="number" min={0} max={200} className={INPUT} value={plan.from} onChange={(event) => setPlan({ ...plan, from: event.target.value })} />
          </div>
          <div>
            <label htmlFor={`${formId}-to`} className={LABEL}>to</label>
            <input id={`${formId}-to`} type="number" min={0} max={200} className={INPUT} value={plan.to} onChange={(event) => setPlan({ ...plan, to: event.target.value })} />
          </div>
          <div>
            <label htmlFor={`${formId}-pattern`} className={LABEL}>Floor names</label>
            <select id={`${formId}-pattern`} className={INPUT} value={plan.pattern} onChange={(event) => setPlan({ ...plan, pattern: event.target.value as FloorPattern })}>
              {FLOOR_PATTERNS.map((pattern) => (
                <option key={pattern} value={pattern}>{FLOOR_PATTERN_LABELS[pattern]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-skip`} className={LABEL}>Skip numbers <span className="font-normal text-gray-400">(e.g. 13)</span></label>
            <input id={`${formId}-skip`} className={INPUT} value={plan.skip} placeholder="13" onChange={(event) => setPlan({ ...plan, skip: event.target.value })} />
          </div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
          {problem ? (
            <p className="text-red-600">{problem}</p>
          ) : fresh.length === 0 ? (
            <p className="text-gray-500">Every floor of this plan already exists.</p>
          ) : (
            <>
              <p className="text-xs font-medium text-gray-500">
                {fresh.length} new floor{fresh.length === 1 ? '' : 's'}
                {preview.length > fresh.length && `, ${preview.length - fresh.length} already there`}
              </p>
              <p className="mt-1 text-gray-800">{shown.join(', ')}</p>
            </>
          )}
        </div>
      </form>
    </Modal>
  )
}

function FloorDialog({
  floor,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  floor: FloorRef | null
  busy: boolean
  error: string | null
  onClose: () => void
  onSubmit: (values: { label: string; level: string }) => void
}) {
  const formId = useId()
  const [values, setValues] = useState({ label: floor?.label ?? '', level: floor?.level?.toString() ?? '' })
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      size="sm"
      title={floor ? `Rename ${floor.label}` : 'Add floor'}
      footer={<DialogFooter formId={formId} busy={busy} busyLabel="Saving…" label={floor ? 'Save' : 'Add floor'} onClose={onClose} />}
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(values)
        }}
      >
        <DialogError error={error} />
        <div>
          <label htmlFor={`${formId}-label`} className={LABEL}>Floor name</label>
          <input id={`${formId}-label`} className={INPUT} required maxLength={60} placeholder="e.g. 12F" value={values.label} onChange={(event) => setValues({ ...values, label: event.target.value })} />
        </div>
        <div>
          <label htmlFor={`${formId}-level`} className={LABEL}>Level <span className="font-normal text-gray-400">(storey number; basements negative)</span></label>
          <input id={`${formId}-level`} type="number" className={INPUT} placeholder="12" value={values.level} onChange={(event) => setValues({ ...values, level: event.target.value })} />
        </div>
      </form>
    </Modal>
  )
}

function UnitsDialog({
  floor,
  defaultUnitType,
  wholeFloorLeasedTo,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  floor: FloorRef | null
  defaultUnitType: 'suite' | 'residence'
  wholeFloorLeasedTo: string | null
  busy: boolean
  error: string | null
  onClose: () => void
  onSubmit: (values: { labels: string[]; unitType: UnitType; areaSqm: string }) => void
}) {
  const formId = useId()
  const [mode, setMode] = useState<'single' | 'generate'>(floor ? 'generate' : 'single')
  const [unitType, setUnitType] = useState<Exclude<UnitType, 'whole_floor'>>(floor ? defaultUnitType : 'common_area')
  const [label, setLabel] = useState('')
  const [area, setArea] = useState('')
  const [batch, setBatch] = useState({ prefix: unitPrefix(floor), count: '4', pattern: 'letter' as UnitPattern, start: '1' })
  const labels =
    mode === 'single'
      ? [label.trim()].filter(Boolean)
      : generateUnitLabels({ prefix: batch.prefix, count: Number(batch.count) || 0, pattern: batch.pattern, start: Number(batch.start) || 1 })
  const divides = floor !== null && !floor.split && splitsFloor(unitType)

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      size="md"
      title={floor ? `Add units to ${floor.label}` : 'Add a space without a floor'}
      description={floor ? 'Suites and residences are leased; common areas (lobby, pantry) are only named on requests.' : 'A house, the parking or the grounds.'}
      footer={<DialogFooter formId={formId} busy={busy} busyLabel="Adding…" label={labels.length > 1 ? `Add ${labels.length} units` : 'Add unit'} onClose={onClose} />}
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (labels.length) onSubmit({ labels, unitType, areaSqm: area })
        }}
      >
        <DialogError error={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${formId}-type`} className={LABEL}>Kind</label>
            <select id={`${formId}-type`} className={INPUT} value={unitType} onChange={(event) => setUnitType(event.target.value as Exclude<UnitType, 'whole_floor'>)}>
              {UNIT_KINDS.map((kind) => (
                <option key={kind} value={kind}>{UNIT_TYPE_LABELS[kind]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-area`} className={LABEL}>Area per unit (m²) <span className="font-normal text-gray-400">(optional)</span></label>
            <input id={`${formId}-area`} type="number" min={0} step="0.01" className={INPUT} value={area} onChange={(event) => setArea(event.target.value)} />
          </div>
        </div>
        <div className="flex gap-4 text-sm text-gray-700" role="radiogroup" aria-label="How to add">
          <label className="flex items-center gap-2">
            <input type="radio" name={`${formId}-mode`} className="text-green-600 focus:ring-green-500" checked={mode === 'single'} onChange={() => setMode('single')} /> One unit
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`${formId}-mode`} className="text-green-600 focus:ring-green-500" checked={mode === 'generate'} onChange={() => setMode('generate')} /> Several, numbered
          </label>
        </div>
        {mode === 'single' ? (
          <div>
            <label htmlFor={`${formId}-label`} className={LABEL}>Name</label>
            <input id={`${formId}-label`} className={INPUT} maxLength={60} required placeholder={floor ? `e.g. ${unitPrefix(floor)}A` : 'e.g. Parking, Main house'} value={label} onChange={(event) => setLabel(event.target.value)} />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label htmlFor={`${formId}-prefix`} className={LABEL}>Prefix</label>
              <input id={`${formId}-prefix`} className={INPUT} maxLength={20} value={batch.prefix} onChange={(event) => setBatch({ ...batch, prefix: event.target.value })} />
            </div>
            <div>
              <label htmlFor={`${formId}-pattern`} className={LABEL}>Style</label>
              <select id={`${formId}-pattern`} className={INPUT} value={batch.pattern} onChange={(event) => setBatch({ ...batch, pattern: event.target.value as UnitPattern })}>
                <option value="letter">Letters (A, B…)</option>
                <option value="number">Numbers (01, 02…)</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${formId}-count`} className={LABEL}>How many</label>
              <input id={`${formId}-count`} type="number" min={1} max={UNIT_LIMITS.perBatch} className={INPUT} value={batch.count} onChange={(event) => setBatch({ ...batch, count: event.target.value })} />
            </div>
            <div>
              <label htmlFor={`${formId}-start`} className={LABEL}>Start at</label>
              <input id={`${formId}-start`} type="number" min={1} className={INPUT} value={batch.start} onChange={(event) => setBatch({ ...batch, start: event.target.value })} />
            </div>
            <p className="text-sm text-gray-800 sm:col-span-4">
              <span className="text-xs font-medium text-gray-500">Preview: </span>
              {labels.length ? (labels.length > 10 ? `${labels.slice(0, 8).join(', ')} … ${labels[labels.length - 1]}` : labels.join(', ')) : '—'}
            </p>
          </div>
        )}
        {divides && (
          <p className={cn('rounded-lg border px-3 py-2 text-xs', wholeFloorLeasedTo ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800')}>
            {wholeFloorLeasedTo
              ? `${floor?.label} is leased as a whole to ${wholeFloorLeasedTo}. End that lease before dividing the floor.`
              : `This divides ${floor?.label}: it is no longer leased as one unit, but per ${UNIT_TYPE_LABELS[unitType].toLowerCase()}.`}
          </p>
        )}
      </form>
    </Modal>
  )
}

function EditUnitDialog({
  unit,
  floorLabel,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  unit: UnitWithLease
  floorLabel: string | null
  busy: boolean
  error: string | null
  onClose: () => void
  onSubmit: (values: { label: string; unitType: UnitType; areaSqm: string }) => void
}) {
  const formId = useId()
  const [values, setValues] = useState({ label: unit.label, unitType: unit.unit_type, areaSqm: unit.area_sqm ? String(Number(unit.area_sqm)) : '' })
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      size="sm"
      title={`Edit ${unitLocation(floorLabel, unit)}`}
      footer={<DialogFooter formId={formId} busy={busy} busyLabel="Saving…" label="Save" onClose={onClose} />}
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit(values)
        }}
      >
        <DialogError error={error} />
        <div>
          <label htmlFor={`${formId}-label`} className={LABEL}>Name</label>
          <input id={`${formId}-label`} className={INPUT} required maxLength={60} value={values.label} onChange={(event) => setValues({ ...values, label: event.target.value })} />
        </div>
        <div>
          <label htmlFor={`${formId}-type`} className={LABEL}>Kind</label>
          <select id={`${formId}-type`} className={INPUT} value={values.unitType} onChange={(event) => setValues({ ...values, unitType: event.target.value as UnitType })}>
            {UNIT_KINDS.map((kind) => (
              <option key={kind} value={kind}>{UNIT_TYPE_LABELS[kind]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${formId}-area`} className={LABEL}>Area (m²)</label>
          <input id={`${formId}-area`} type="number" min={0} step="0.01" className={INPUT} value={values.areaSqm} onChange={(event) => setValues({ ...values, areaSqm: event.target.value })} />
        </div>
      </form>
    </Modal>
  )
}

function LeaseDialog({
  title,
  description,
  companies,
  wording,
  today,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  title: string
  description: string
  companies: Array<{ id: string; name: string }>
  wording: { singular: string; lower: string }
  today: string
  busy: boolean
  error: string | null
  onClose: () => void
  onSubmit: (values: { companyId: string; startsOn: string }) => void
}) {
  const formId = useId()
  const [values, setValues] = useState({ companyId: '', startsOn: today })
  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!busy}
      size="sm"
      title={title}
      description={description}
      footer={<DialogFooter formId={formId} busy={busy} busyLabel="Leasing…" label="Lease" onClose={onClose} />}
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (values.companyId) onSubmit(values)
        }}
      >
        <DialogError error={error} />
        {companies.length === 0 ? (
          <p className="text-sm text-gray-500">Add a {wording.lower} in Tenant Companies first.</p>
        ) : (
          <div>
            <label htmlFor={`${formId}-company`} className={LABEL}>{wording.singular}</label>
            <select id={`${formId}-company`} className={INPUT} required value={values.companyId} onChange={(event) => setValues({ ...values, companyId: event.target.value })}>
              <option value="">Select…</option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>{company.name}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor={`${formId}-start`} className={LABEL}>Lease starts</label>
          <input id={`${formId}-start`} type="date" className={INPUT} required value={values.startsOn} onChange={(event) => setValues({ ...values, startsOn: event.target.value })} />
        </div>
      </form>
    </Modal>
  )
}
