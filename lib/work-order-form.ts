import type { SupabaseClient } from '@supabase/supabase-js'
import { costingToLineItems, formatQtyUnit, latestCosting, lineItemTotal, providedByLabel, roundMoney } from '@/lib/costing'
import { getPriorityOption } from '@/lib/priority'
import { formatRoleName } from '@/lib/roles'
import { toPdfJpeg, toPdfLogo } from '@/lib/image-upload'
import { resolveReportSettings, type ReportSettingsRow } from '@/lib/report-settings'
import { downloadStoredFile } from '@/lib/storage-files'
import {
  ACKNOWLEDGMENT_ROWS,
  buildFormLetterhead,
  type FormAcknowledgment,
  type FormCostRow,
  type FormLogo,
  type FormPerson,
  type FormProfile,
  type WorkOrderFormData,
} from '@/lib/work-order-form-data'

/** The property columns the form reads: everything (the report settings of 028 included) and the letterhead. */
export const FORM_PROPERTY_SELECT =
  '*, organization:organizations!properties_organization_id_fkey(slug, name, legal_name, address, city, country, contact_phone)'

export {
  ACKNOWLEDGMENT_ROWS,
  MIN_COST_ROWS,
  type FormAcknowledgment,
  type FormCostRow,
  type FormPerson,
  type WorkOrderFormData,
} from '@/lib/work-order-form-data'

const MAX_FORM_PHOTOS = 6

type Rel<T> = T | T[] | null | undefined

/** `properties(*)`: the report columns of 028 are absent on older databases, so the settings fall back to defaults. */
interface FormProperty extends FormProfile, ReportSettingsRow {
  fax?: string | null
  organization: Rel<FormProfile>
}

function one<T>(value: Rel<T>): T | null {
  if (!value) return null
  return Array.isArray(value) ? value[0] ?? null : value
}

interface PersonRow {
  id: string
  full_name: string | null
  roles: Rel<{ name?: string }>
}

function present(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Builds the Work Order Request form for a work order. It fills in as the workflow progresses. */
export async function loadWorkOrderForm(
  service: SupabaseClient,
  workOrderId: string,
  options: { includeSignatures?: boolean } = {}
): Promise<WorkOrderFormData | null> {
  const { data: wo } = await service
    .from('work_orders')
    .select(`
      *,
      engineers!work_orders_engineer_id_fkey(id, full_name, email, roles:property_roles(name)),
      properties(${FORM_PROPERTY_SELECT}),
      work_order_reports!work_order_reports_work_order_id_fkey(*),
      work_order_costings!work_order_costings_work_order_id_fkey(*),
      work_order_completion_evidence!work_order_completion_evidence_work_order_id_fkey(*)
    `)
    .eq('id', workOrderId)
    .single()

  if (!wo) return null

  const report = one(wo.work_order_reports as Rel<Record<string, any>>)
  const costings = wo.work_order_costings as Rel<Record<string, any>>
  const costing = latestCosting(costings ? (Array.isArray(costings) ? costings : [costings]) : [])
  const evidence = one(wo.work_order_completion_evidence as Rel<Record<string, any>>)
  const property = one(wo.properties as Rel<FormProperty>)
  const organization = one(property?.organization)
  const engineer = one(wo.engineers as Rel<PersonRow>)

  const [{ data: assignedEvents }, { data: trailRows }] = await Promise.all([
    service
      .from('work_order_events')
      .select('created_at')
      .eq('work_order_id', workOrderId)
      .eq('event_type', 'assigned')
      .order('created_at', { ascending: true })
      .limit(1),
    // "Noted by" is the latest approval; a send-back (D28) is also a final_verification row
    service
      .from('approval_trail')
      .select('stage, actor_name')
      .eq('work_order_id', workOrderId)
      .eq('stage', 'final_verification')
      .eq('decision', 'approved')
      .order('created_at', { ascending: false })
      .limit(1),
  ])

  const personIds = [report?.inspected_by_id, costing?.submitted_by_id, wo.head_engineer_id, evidence?.submitted_by_id]
    .filter((id): id is string => typeof id === 'string')
  const people = new Map<string, PersonRow>()
  if (personIds.length > 0) {
    const { data: personRows } = await service
      .from('engineers')
      .select('id, full_name, roles:property_roles(name)')
      .in('id', personIds)
    for (const person of (personRows ?? []) as unknown as PersonRow[]) people.set(person.id, person)
  }
  const personOf = (person: PersonRow | null | undefined): FormPerson => ({
    name: present(person?.full_name),
    position: present(formatRoleName(one(person?.roles)?.name, '')),
  })

  const letterhead = buildFormLetterhead(property, organization)
  const settings = resolveReportSettings(property)

  const isThirdParty = wo.execution_mode === 'third_party'
  const contractorName = present(wo.contractor_name)
  const engineerName = present(engineer?.full_name)

  // Materials, Tools and Labor: a labour row followed by the line items.
  const costRows: FormCostRow[] = []
  let estimatedTotal: number | null = null
  if (costing) {
    const labourTotal = Number(costing.labour_total ?? 0)
    const labourHours = Number(costing.labour_hours ?? 0)
    if (labourTotal > 0) {
      costRows.push({
        description: 'Labour',
        qtyUnit: `${labourHours} hr`,
        providedBy: providedByLabel('engineering'),
        unitCost: Number(costing.labour_rate ?? 0),
        totalCost: labourTotal,
        excluded: false,
      })
    }
    for (const item of costingToLineItems(costing)) {
      const excluded = item.provided_by === 'tenant'
      costRows.push({
        description: item.description,
        qtyUnit: formatQtyUnit(item),
        providedBy: providedByLabel(item.provided_by),
        unitCost: item.unit_cost,
        totalCost: lineItemTotal(item),
        excluded,
      })
    }
    estimatedTotal = roundMoney(Number(costing.grand_total ?? 0))
  }

  const preparedPerson = people.get(costing?.submitted_by_id) ?? people.get(report?.inspected_by_id) ?? engineer
  const headEngineer = people.get(wo.head_engineer_id)
  const verification = (trailRows ?? [])[0] as { actor_name?: string } | undefined
  const notedBy: FormPerson = headEngineer
    ? personOf(headEngineer)
    : { name: present(verification?.actor_name), position: null }

  // Photos left off the form (Report Settings) are not loaded at all
  const photos = settings.sections.photos
    ? (Array.isArray(report?.photo_urls) ? report.photo_urls : [])
      .filter((url: unknown): url is string => typeof url === 'string' && url.startsWith('http'))
      .slice(0, MAX_FORM_PHOTOS)
    : []

  const technician = present(people.get(evidence?.submitted_by_id)?.full_name) ?? engineerName
  const acknowledgments: FormAcknowledgment[] = Array.from({ length: ACKNOWLEDGMENT_ROWS }, () => ({
    technician: null, date: null, acknowledgedBy: null, signature: null, signedAt: null,
  }))
  if (evidence?.submitted_at || wo.signed_at) {
    acknowledgments[0] = {
      technician,
      date: evidence?.submitted_at ?? null,
      acknowledgedBy: present(wo.signed_by_name),
      signature: options.includeSignatures ? present(wo.signature_data) : null,
      signedAt: wo.signed_at ?? null,
    }
  }

  return {
    status: wo.status,
    corporation: letterhead.corporation,
    addressLine: letterhead.addressLine,
    contactLine: letterhead.contactLine,
    logoUrl: settings.logoUrl,
    title: settings.title,
    subtitle: settings.subtitle,
    sections: settings.sections,
    date: report?.created_at ?? wo.created_at ?? null,
    woNumber: wo.wo_number,
    tenantLessee: present(report?.tenant_lessee),
    contactPerson: present(report?.reported_by_name),
    contactDetail: present(report?.reported_by_contact),
    location: present(report?.location_notes),
    startAt: (assignedEvents ?? [])[0]?.created_at ?? null,
    completedAt: evidence?.submitted_at ?? wo.signed_at ?? null,
    serviceProvider: isThirdParty && contractorName ? contractorName : letterhead.propertyName,
    serviceContact: isThirdParty ? present(wo.contractor_contact) ?? engineerName : engineerName,
    leadTime: getPriorityOption(wo.priority)?.sla ?? null,
    description: present(report?.fault_description),
    photos,
    costRows,
    hasExcludedRows: costRows.some((row) => row.excluded),
    estimatedTotal,
    terms: settings.terms,
    preparedBy: personOf(preparedPerson),
    notedBy,
    tenantApproval: {
      name: present(wo.costing_approved_by_name),
      date: wo.costing_approved_at ?? null,
      signature: options.includeSignatures ? present(wo.costing_approval_signature) : null,
    },
    acknowledgments,
  }
}

/** The logo for the PDF (react-pdf cannot embed WebP): a PNG with its pixel size, or null when missing or unreadable. */
export async function fetchFormLogo(service: SupabaseClient, url: string | null): Promise<FormLogo | null> {
  if (!url) return null
  try {
    const file = await downloadStoredFile(service, url)
    return file ? await toPdfLogo(file.buffer) : null
  } catch {
    return null
  }
}

/** Downloads the report photos (from the private bucket) as JPEG buffers for embedding in the PDF; failures are skipped. */
export async function fetchFormPhotoBuffers(service: SupabaseClient, urls: string[]): Promise<Buffer[]> {
  const buffers = await Promise.all(
    urls.map(async (url) => {
      try {
        // Only our own stored files are read; other URLs are ignored
        const file = await downloadStoredFile(service, url)
        if (!file) return null
        return await toPdfJpeg(file.buffer)
      } catch {
        return null
      }
    })
  )
  return buffers.filter((buffer): buffer is Buffer => buffer !== null)
}
