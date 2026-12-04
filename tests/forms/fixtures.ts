import type { FormData } from '@/lib/forms/schema'
import type { FormPdfMeta } from '@/components/pdf/forms/FormPdf'

/** A 1×1 PNG data URL (valid signature). */
export const SIGNATURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

export const META: FormPdfMeta = {
  title: 'Test form',
  controlNo: '0014078',
  companyName: 'Acme Philippines',
  submittedAt: '05 Dec 2026, 9:00 AM',
  revision: 1,
  statusLabel: 'Pending',
  decidedAt: null,
  decidedBy: null,
  approved: false,
}

/** Filled values for every built-in form (valid for submission). */
export const FILLED: Record<string, FormData> = {
  elevator_request: {
    date: '2026-12-07', time_slot: '8:00 AM – 10:00 AM', time_out: '10:00', floor_levels: '12F', elevator_no: 'SE-2', passengers: 4,
    company: 'Acme Philippines', work_description: 'Delivery of office chairs\nTwo trips', remarks: 'Fragile',
    requested_by_name: 'Ana Santos', requested_by_signature: SIGNATURE,
  },
  hot_work_permit: {
    job_date: '2026-12-08', start_time: '09:00', expiration: '17:00', applicant_name: 'Ana Santos', applicant_company: 'Acme',
    supervisor_name: 'Ben Cruz', supervisor_company: 'WeldCo', work_location: 'Pantry, 12F — welding of steel brackets',
    fw_q1: 'no', fw_q2: 'no', fw_q3: 'yes', fw_q4: 'no', fw_q5: 'no', fire_watchers: 'Carl Reyes',
    undertaking_ack: true, department: 'Acme', hot_work_person: 'Dan Lim', applicant_signature: SIGNATURE,
  },
  tools_equipment_entry: {
    contractor: 'WeldCo', date: '2026-12-08', prepared_by_name: 'Ben Cruz', prepared_by_signature: SIGNATURE,
    items: [{ description: 'Welding machine', qty: '1', unit: 'unit', remarks: 'Inspected' }, { description: 'Grinder', qty: '2', unit: 'pcs' }],
  },
  workers_access_permit: {
    tenant_company: 'Acme Philippines', tenant_tel: '(02) 8123 4567', tenant_rep_name: 'Ana Santos', contractor: 'WeldCo',
    area_of_works: '12F pantry', description_of_works: 'Install steel brackets', personnel: [{ name: 'Dan Lim' }, { name: 'Eve Tan' }],
    commencement_date: '2026-12-08', commencement_time: '08:00', completion_date: '2026-12-10', completion_time: '17:00',
    tools_equipment: 'Welding machine, grinder', application_date: '2026-12-05', tenant_print_name: 'Ana Santos',
    tenant_signature: SIGNATURE, fitout_ack: true, ack_company: 'Acme Philippines', ack_name: 'Ana Santos',
    ack_signature: SIGNATURE, ack_date: '2026-12-05',
  },
}
