import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { formatPHT } from '@/lib/utils'
import { priorityLabel } from '@/lib/priority'
import StatusBadge from '@/components/work-orders/StatusBadge'
import NewServiceRequestModal from './NewServiceRequestModal'
import { requirePage } from '@/lib/authz/guard'
import { can } from '@/lib/authz/permissions'
import { applyWorkOrderScope } from '@/lib/authz/records'
import { loadCommonAreas, loadStructure } from '@/lib/structure'
import { unitLocation } from '@/lib/structure-labels'
import type { UnitType } from '@/types'

interface Props {
  params: Promise<{ slug: string }>
}

function rowsOf<T>(value: T | T[] | null | undefined): T[] {
  if (!value) return []
  return Array.isArray(value) ? value : [value]
}

export default async function ServiceRequestsPage({ params }: Props) {
  const { slug } = await params
  const { service, property, actor } = await requirePage(slug, 'workRequest.view')
  const canSubmit = can(actor, 'workRequest.submitOnBehalf')
  const [{ companies }, commonAreas] = await Promise.all([loadStructure(service, property.id), canSubmit ? loadCommonAreas(service, property.id) : Promise.resolve([])])
  const companyNames = new Map(companies.map((company) => [company.id, company.name]))
  const onBehalfCompanies = companies
    .filter((company) => company.is_active)
    .map((company) => ({ id: company.id, name: company.name, units: company.units.map((unit) => ({ id: unit.id, label: unit.location })) }))
  const commonAreaOptions = commonAreas.map((area) => ({ id: area.id, label: area.location }))

  // Query reactive work orders directly, embed fault reports as children
  const baseQuery = service
    .from('work_orders')
    .select(`
      id,
      wo_number,
      status,
      priority,
      created_at,
      company_id,
      floors(label),
      units(label, unit_type),
      work_order_reports!work_order_reports_work_order_id_fkey(
        id, fault_description, location_notes, reported_by_name, urgency, created_at
      )
    `)
    .eq('property_id', property.id)
    .eq('type', 'reactive')
  // Members with assigned scope (Service Group) only list the work assigned to them (D14)
  const reportQuery = applyWorkOrderScope(baseQuery, actor)
  const { data: reactiveWOs } = reportQuery
    ? await reportQuery.order('created_at', { ascending: false })
    : { data: [] }

  type ReportRow = {
    id: string
    fault_description: string
    location_notes: string | null
    reported_by_name: string
    urgency: string | null
    created_at: string
  }
  type WoRow = {
    id: string
    wo_number: string
    status: string
    priority: string | null
    created_at: string
    company_id: string | null
    floors: { label: string } | { label: string }[] | null
    units: { label: string; unit_type: UnitType } | { label: string; unit_type: UnitType }[] | null
    work_order_reports: ReportRow | ReportRow[] | null
  }

  const rows = (reactiveWOs ?? []) as unknown as WoRow[]

  const urgencyColour: Record<string, string> = {
    critical: 'bg-red-100 text-red-700',
    high: 'bg-orange-100 text-orange-700',
    medium: 'bg-yellow-100 text-yellow-700',
    low: 'bg-gray-100 text-gray-600',
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Service Reports</h2>
          <p className="text-sm text-gray-500 mt-0.5">{rows.length} submitted</p>
        </div>
        {canSubmit && <NewServiceRequestModal slug={slug} companies={onBehalfCompanies} commonAreas={commonAreaOptions} />}
      </div>

      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
          <AlertTriangle className="w-8 h-8 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500 text-sm">No service reports submitted yet.</p>
          {canSubmit && (
            <div className="mt-4">
              <NewServiceRequestModal slug={slug} companies={onBehalfCompanies} commonAreas={commonAreaOptions} triggerLabel="Submit your first report" variant="link" />
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  {['WO #', 'Description', 'Company / Unit', 'Location', 'Reported By', 'Priority', 'Status', 'Submitted'].map((h) => (
                    <th key={h} className="text-left px-5 py-3 text-xs font-medium text-gray-500 uppercase tracking-wider">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((wo) => {
                  const r = rowsOf(wo.work_order_reports)[0]
                  const place = unitLocation(rowsOf(wo.floors)[0]?.label, rowsOf(wo.units)[0])
                  return (
                    <tr key={wo.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-5 py-3">
                        <Link
                          href={`/${slug}/work-orders/${wo.id}`}
                          className="font-medium text-green-700 hover:underline"
                        >
                          {wo.wo_number}
                        </Link>
                      </td>
                      <td className="px-5 py-3 text-gray-700 max-w-xs truncate">{r?.fault_description ?? '—'}</td>
                      <td className="px-5 py-3 text-gray-600">
                        {wo.company_id ? (
                          <div>{companyNames.get(wo.company_id) ?? '—'}</div>
                        ) : (
                          <span className="text-xs text-gray-400">Staff only</span>
                        )}
                        {place && <div className="text-xs text-gray-400">{place}</div>}
                      </td>
                      <td className="px-5 py-3 text-gray-600">{r?.location_notes ?? '—'}</td>
                      <td className="px-5 py-3 text-gray-600">{r?.reported_by_name ?? '—'}</td>
                      <td className="px-5 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${urgencyColour[r?.urgency ?? ''] ?? 'bg-gray-100 text-gray-500'}`}>
                          {priorityLabel(r?.urgency ?? wo.priority)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={wo.status as Parameters<typeof StatusBadge>[0]['status']} />
                      </td>
                      <td className="px-5 py-3 text-gray-500">
                        {formatPHT(wo.created_at)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
