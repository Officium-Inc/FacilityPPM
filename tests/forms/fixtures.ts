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

export const IMAGE_OK = 'https://proj.supabase.co/storage/v1/object/public/receipts/form-templates/p/t/img-1.png'

/** A document with every kind of block (the sample used across the document tests). */
export const SAMPLE_DOCUMENT = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'Move-in Request' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Company: ', marks: [{ type: 'bold' }] },
        { type: 'token', attrs: { binding: 'company.name' } },
        { type: 'text', text: '  No. ' },
        { type: 'controlNo' },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Move-in date: ' },
        { type: 'field', attrs: { key: 'move_date', kind: 'date', label: 'Move-in date', required: true, size: 'short' } },
        { type: 'text', text: ' Elevator needed? ' },
        { type: 'field', attrs: { key: 'elevator', kind: 'yes_no', label: 'Elevator needed', required: true } },
      ],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Elevator slot: ' },
        { type: 'field', attrs: { key: 'slot', kind: 'select', label: 'Elevator slot', options: ['Morning', 'Afternoon'], requiredIf: { anyYes: ['elevator'] } } },
      ],
    },
    {
      type: 'table',
      content: [
        { type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Contact' }] }] }, { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Phone' }] }] }] },
        {
          type: 'tableRow',
          content: [
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'contact', kind: 'text', label: 'Contact person', required: true } }] }] },
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'phone', kind: 'text', label: 'Phone', format: 'phone' } }] }] },
          ],
        },
      ],
    },
    { type: 'repeatingTable', attrs: { key: 'items', label: 'Items', columns: [{ label: 'Item', type: 'text', required: true }, { label: 'Qty', type: 'number' }], maxRows: 20, pdfRows: 6 } },
    { type: 'notice', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Moves happen after office hours only.' }] }] },
    { type: 'pageBreak' },
    {
      type: 'columns',
      content: [
        { type: 'column', content: [{ type: 'longText', attrs: { key: 'notes', label: 'Notes', lines: 3 } }] },
        { type: 'column', content: [{ type: 'image', attrs: { src: IMAGE_OK, width: 50 } }] },
      ],
    },
    { type: 'acknowledgement', attrs: { key: 'rules_ack', label: 'House rules', statement: 'I have read the house rules.', required: true } },
    { type: 'signatureBlock', attrs: { key: 'tenant_sig', label: 'Requested by', required: true, withName: true, withDate: true } },
    { type: 'signatureBlock', attrs: { key: 'approved', label: 'Approved by', filledBy: 'staff', withName: true, withDate: false } },
    { type: 'paragraph' },
  ],
}
