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

/**
 * A document using the Word-like features: page layout with header and footer, fonts, sizes, colours, highlight,
 * raised/lowered and struck text, paragraph spacing and indent, a borderless table with a merged, coloured cell, an
 * aligned image, and free-placed fields pinned to blocks.
 */
export const RICH_DOCUMENT = {
  type: 'doc',
  attrs: {
    layout: {
      margins: { top: 54, right: 54, bottom: 54, left: 54 },
      font: 'Carlito',
      fontSize: 11,
      lineHeight: 1.15,
      paragraphAfter: 6,
      header: { left: '{form}', right: 'No. {controlNo}' },
      footer: { center: 'Page {page} of {pages}' },
    },
    floating: [
      { anchor: 'bname', x: 300, y: 0, w: 14, h: 14, kind: 'checkbox', attrs: { key: 'agree', label: 'Agree', statement: 'I agree to the house rules.' } },
      { anchor: 'bname', x: 72, y: 0, w: 180, h: 16, kind: 'text', attrs: { key: 'full_name', label: 'Full name', required: true, fontSize: 10 } },
      { anchor: 'bsign', x: 0, y: 20, w: 180, h: 40, kind: 'signature', attrs: { key: 'free_sig', label: 'Signature', required: true } },
    ],
  },
  content: [
    {
      type: 'heading',
      attrs: { id: 'btitle', level: 1, textAlign: 'center', spaceAfter: 12 },
      content: [{ type: 'text', text: 'Fit-out Permit', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Tinos', fontSize: '20pt', color: '#1d4ed8' } }] }],
    },
    {
      type: 'paragraph',
      attrs: { id: 'bname', lineHeight: 1.5, indent: 1 },
      content: [
        { type: 'text', text: 'Name:', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' H' },
        { type: 'text', text: '2', marks: [{ type: 'subscript' }] },
        { type: 'text', text: 'O ' },
        { type: 'text', text: 'old', marks: [{ type: 'strike' }] },
        { type: 'text', text: ' new', marks: [{ type: 'superscript' }, { type: 'highlight', attrs: { color: '#bbf7d0' } }] },
      ],
    },
    {
      type: 'table',
      attrs: { id: 'btable', borders: 'none' },
      content: [
        {
          type: 'tableRow',
          content: [
            { type: 'tableHeader', attrs: { rowspan: 2, background: '#fef9c3' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Area' }] }] },
            { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Work' }] }] },
          ],
        },
        { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'work', kind: 'text', label: 'Work' } }] }] }] },
      ],
    },
    { type: 'image', attrs: { id: 'bimage', src: IMAGE_OK, width: 40, align: 'right' } },
    { type: 'paragraph', attrs: { id: 'bsign' }, content: [{ type: 'text', text: 'Sign below.' }] },
  ],
}

const cell = (content: unknown[]) => ({ type: 'tableCell', content: [{ type: 'paragraph', content }] })
const right = { textAlign: 'right' }
const head = (role: string, text: string, align?: object) => ({ type: 'tableHeader', attrs: { role }, content: [{ type: 'paragraph', ...(align ? { attrs: align } : {}), content: [{ type: 'text', text }] }] })
const td = (text: string, align?: object) => ({ type: 'tableCell', content: [{ type: 'paragraph', ...(align ? { attrs: align } : {}), ...(text ? { content: [{ type: 'text', text }] } : {}) }] })

/**
 * A quotation: a narrower centred table with a taller row, a pricing table (a table with column types: a merged
 * section row, an item with a description under its name, discounts, VAT, an item whose quantity the tenant sets, an
 * optional item, and a stale amount the server clears) and a signature switched to a free field (its printed name and
 * date as free fields under the signature block's keys). In Caladea, which has no peso sign: amounts print in Tinos.
 */
export const PRICING_DOCUMENT = {
  type: 'doc',
  attrs: {
    layout: { margins: { top: 54, right: 54, bottom: 54, left: 54 }, font: 'Caladea', fontSize: 11, lineHeight: 1.15, paragraphAfter: 6 },
    floating: [
      { anchor: 'bsign', x: 0, y: 0, w: 180, h: 48, kind: 'signature', attrs: { key: 'approval', label: 'Approval', required: true } },
      { anchor: 'bsign', x: 0, y: 52, w: 180, h: 18, kind: 'text', attrs: { key: 'approval_name', label: 'Approval — printed name', required: true, prefill: 'member.name' } },
      { anchor: 'bsign', x: 204, y: 52, w: 96, h: 18, kind: 'date', attrs: { key: 'approval_date', label: 'Approval — date', required: true, prefill: 'today' } },
    ],
  },
  content: [
    { type: 'heading', attrs: { id: 'btitle', level: 1 }, content: [{ type: 'text', text: 'Quotation' }] },
    {
      type: 'table',
      attrs: { id: 'bterms', width: 60, align: 'center' },
      content: [
        { type: 'tableRow', attrs: { height: 30 }, content: [cell([{ type: 'text', text: 'Valid until' }]), cell([{ type: 'field', attrs: { key: 'valid_until', kind: 'date', label: 'Valid until' } }])] },
        { type: 'tableRow', content: [cell([{ type: 'text', text: 'Reference' }]), cell([{ type: 'text', text: 'Q-001' }])] },
      ],
    },
    {
      type: 'table',
      attrs: { id: 'bprice', pricing: { key: 'fees', label: 'Fees', required: true, tax: { label: 'VAT', rate: 12 } } },
      content: [
        { type: 'tableRow', content: [head('item', 'Item'), head('price', 'Unit price', right), head('qty', 'Qty', right), head('discount', 'Discount', right), head('amount', 'Amount', right)] },
        // A section heading: one cell across the table, no price
        { type: 'tableRow', attrs: { item: { id: 'i9' } }, content: [{ type: 'tableCell', attrs: { colspan: 5, background: '#f3f4f6' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Permits and services', marks: [{ type: 'bold' }] }] }] }] },
        {
          type: 'tableRow',
          attrs: { item: { id: 'i1' } },
          content: [
            { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Permit fee' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Processing of the permit' }] }] },
            td('₱1,500.00', right),
            td('1', right),
            td('', right),
            td('₱999.00', right),
          ],
        },
        { type: 'tableRow', attrs: { item: { id: 'i2', editableQty: true, minQty: 1, maxQty: 12 } }, content: [td('Security guard (per hour)'), td('250.50', right), td('2', right), td('10%', right), td('', right)] },
        { type: 'tableRow', attrs: { item: { id: 'i3', optional: true } }, content: [td('Cleaning'), td('800', right), td('', right), td('', right), td('', right)] },
      ],
    },
    { type: 'paragraph', attrs: { id: 'bsign' } },
  ],
}
