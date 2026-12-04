import { describe, expect, it } from 'vitest'
import { BUILTIN_FORMS } from '@/lib/forms/builtin'
import {
  applyOverrides,
  applyPrefill,
  formatControlNo,
  isRequired,
  isValidSignature,
  parseFormSchema,
  parseRequiredDocuments,
  validateFormData,
  type FormSchema,
} from '@/lib/forms/schema'
import { FILLED, SIGNATURE } from './fixtures'

const hotWork = BUILTIN_FORMS.hot_work_permit.schema
const access = BUILTIN_FORMS.workers_access_permit.schema
const elevator = BUILTIN_FORMS.elevator_request.schema

const SMALL: FormSchema = {
  schemaVersion: 1,
  layout: 'generic',
  page: { size: 'A4', orientation: 'portrait' },
  fields: [
    { key: 'name', type: 'text', label: 'Name', required: true },
    { key: 'email', type: 'text', label: 'Email', format: 'email' },
    { key: 'count', type: 'number', label: 'Count', integer: true, min: 1, max: 10 },
    { key: 'kind', type: 'select', label: 'Kind', options: [{ value: 'o1', label: 'A' }, { value: 'o2', label: 'B' }] },
    { key: 'items', type: 'table', label: 'Items', required: true, maxRows: 2, columns: [{ key: 'c1', label: 'What', type: 'text', required: true }, { key: 'c2', label: 'Qty', type: 'number' }] },
    { key: 'agree', type: 'checkbox', label: 'Agree', statement: 'I agree', required: true },
    { key: 'sign', type: 'signature', label: 'Signature', required: true },
    { key: 'approved_by', type: 'text', label: 'Approved by', filledBy: 'staff', required: true },
  ],
}

describe('validateFormData', () => {
  it('drops unknown keys and keeps partial drafts', () => {
    const { data, errors } = validateFormData(SMALL, { name: '  Ana  ', hacker: 'x', items: [] }, { mode: 'draft', actor: 'tenant' })
    expect(errors).toEqual({})
    // An unticked box is an answer (false), not a missing one
    expect(data).toEqual({ name: 'Ana', items: [], agree: false })
  })

  it('reports invalid values even in drafts', () => {
    const { errors } = validateFormData(SMALL, { email: 'nope', count: 2.5, kind: 'o9' }, { mode: 'draft', actor: 'tenant' })
    expect(Object.keys(errors).sort()).toEqual(['count', 'email', 'kind'])
  })

  it('requires the required fields, tables, confirmations and signatures on submit', () => {
    const { errors } = validateFormData(SMALL, {}, { mode: 'submit', actor: 'tenant' })
    expect(errors).toMatchObject({ name: 'Required.', items: 'Add at least 1 row.', agree: 'Please confirm.', sign: 'Please sign.' })
    // Staff fields are not the tenant's to fill
    expect(errors.approved_by).toBeUndefined()
  })

  it('checks table rows and caps them at maxRows', () => {
    const rows = [{ c1: '', c2: '3' }, { c1: 'Chair', c2: 'x' }, { c1: 'Extra' }]
    const { data, errors } = validateFormData(SMALL, { items: rows }, { mode: 'submit', actor: 'tenant' })
    expect((data.items as unknown[]).length).toBe(2)
    expect(errors.items).toBe('Row 1: What is required.')
  })

  it('accepts only PNG data URLs as signatures', () => {
    expect(isValidSignature(SIGNATURE)).toBe(true)
    expect(isValidSignature('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
    expect(isValidSignature('data:image/png;base64,<script>')).toBe(false)
    const { errors } = validateFormData(SMALL, { sign: 'javascript:alert(1)' }, { mode: 'draft', actor: 'tenant' })
    expect(errors.sign).toBeDefined()
  })

  it('never lets tenants write staff fields and keeps what staff filled', () => {
    const { data } = validateFormData(SMALL, { approved_by: 'Me' }, { mode: 'draft', actor: 'tenant', base: { approved_by: 'Officer' } })
    expect(data.approved_by).toBe('Officer')
    const fresh = validateFormData(SMALL, { approved_by: 'Me' }, { mode: 'draft', actor: 'tenant' })
    expect(fresh.data.approved_by).toBeUndefined()
  })

  it('lets staff write only staff fields, merged into the submitted data', () => {
    const base = { name: 'Ana', items: [{ c1: 'Chair' }] }
    const { data, errors } = validateFormData(SMALL, { name: 'Changed', approved_by: 'Officer' }, { mode: 'submit', actor: 'staff', base })
    expect(errors).toEqual({})
    expect(data).toMatchObject({ name: 'Ana', approved_by: 'Officer' })
  })

  it('requires fire watchers only when a fire-watch answer is yes (Hot Work Permit)', () => {
    const watchers = hotWork.fields.find((field) => field.key === 'fire_watchers')!
    expect(isRequired(watchers, { fw_q1: 'no', fw_q2: 'no' })).toBe(false)
    expect(isRequired(watchers, { fw_q1: 'no', fw_q4: 'yes' })).toBe(true)
    const { fire_watchers: _omit, ...rest } = FILLED.hot_work_permit
    expect(validateFormData(hotWork, rest, { mode: 'submit', actor: 'tenant' }).errors.fire_watchers).toBe('Required.')
    const allNo = { ...rest, fw_q3: 'no' }
    expect(validateFormData(hotWork, allNo, { mode: 'submit', actor: 'tenant' }).errors).toEqual({})
  })

  it('checks the order of the permit times (Hot Work Permit)', () => {
    const { errors } = validateFormData(hotWork, { ...FILLED.hot_work_permit, start_time: '15:00', expiration: '09:00' }, { mode: 'submit', actor: 'tenant' })
    expect(errors.expiration).toBe('The permit must expire after the start time.')
  })

  it('limits the Workers Access Permit to 7 days, completion after commencement', () => {
    const tooLong = validateFormData(access, { ...FILLED.workers_access_permit, completion_date: '2026-12-16' }, { mode: 'submit', actor: 'tenant' })
    expect(tooLong.errors.completion_date).toMatch(/7 days/)
    const backwards = validateFormData(access, { ...FILLED.workers_access_permit, completion_date: '2026-12-07' }, { mode: 'submit', actor: 'tenant' })
    expect(backwards.errors.completion_date).toMatch(/on or after/)
    const seven = validateFormData(access, { ...FILLED.workers_access_permit, completion_date: '2026-12-15' }, { mode: 'submit', actor: 'tenant' })
    expect(seven.errors).toEqual({})
  })

  it('rejects impossible dates', () => {
    const { errors } = validateFormData(elevator, { date: '2026-02-30' }, { mode: 'draft', actor: 'tenant' })
    expect(errors.date).toBe('Enter a valid date.')
  })
})

describe('applyPrefill', () => {
  const context = {
    company: { name: 'Acme', legal_name: 'Acme Philippines Inc.', main_phone: '8123', floors: ['12F', '14F'] },
    member: { name: 'Ana Santos', email: 'ana@example.com' },
    representative: { name: 'Ben Cruz', phone: '0917' },
    workOrderNumber: 'WO-0042',
    today: '2026-12-04',
  }

  it('fills bound fields from the company and member', () => {
    const data = applyPrefill(access, context)
    expect(data).toMatchObject({ tenant_company: 'Acme', tenant_rep_name: 'Ben Cruz', area_of_works: '12F, 14F' })
  })

  it('never overwrites an answer', () => {
    const data = applyPrefill(access, context, { tenant_company: 'Typed by the tenant' })
    expect(data.tenant_company).toBe('Typed by the tenant')
  })
})

describe('overrides and control numbers', () => {
  it('keeps locked fields required whatever the overrides say', () => {
    const schema = applyOverrides(elevator, { required: { date: false, remarks: true } })
    expect(schema.fields.find((field) => field.key === 'date')!.required).toBe(true)
    expect(schema.fields.find((field) => field.key === 'remarks')!.required).toBe(true)
  })

  it('pads control numbers and adds the prefix', () => {
    expect(formatControlNo(3819, { digits: 4 })).toBe('3819')
    expect(formatControlNo(14078, { digits: 7 })).toBe('0014078')
    expect(formatControlNo(5, { prefix: 'WAP', digits: 7 })).toBe('WAP-0000005')
    expect(formatControlNo(12, { digits: 1 })).toBe('012')
  })
})

describe('parseFormSchema (custom form builder whitelist)', () => {
  it('accepts a valid form and assigns option and column keys', () => {
    const result = parseFormSchema({
      page: { size: 'LEGAL', orientation: 'landscape' },
      serial: { label: 'No.' },
      fields: [
        { key: 'kind', type: 'select', label: 'Kind', options: [{ label: 'One' }, { label: 'Two' }], required: true },
        { key: 'rows', type: 'table', label: 'Rows', columns: [{ label: 'Item' }, { label: 'Qty', type: 'number' }], maxRows: 999 },
      ],
    })
    if (!('schema' in result)) throw new Error(result.error)
    const [kind, rows] = result.schema.fields
    expect(result.schema.layout).toBe('generic')
    expect(result.schema.page).toEqual({ size: 'LEGAL', orientation: 'landscape' })
    expect(kind).toMatchObject({ options: [{ value: 'o1', label: 'One' }, { value: 'o2', label: 'Two' }] })
    expect(rows).toMatchObject({ columns: [{ key: 'c1' }, { key: 'c2', type: 'number' }], maxRows: 50 })
  })

  it('drops attributes it does not know (no conditions, no locked fields, no custom layouts)', () => {
    const result = parseFormSchema({
      layout: 'hot_work_permit',
      fields: [{ key: 'a', type: 'text', label: 'A', locked: true, requiredIf: { filled: 'b' }, onClick: 'alert(1)' }],
    })
    if (!('schema' in result)) throw new Error(result.error)
    expect(result.schema.layout).toBe('generic')
    expect(result.schema.fields[0]).toEqual({ key: 'a', type: 'text', label: 'A', maxLength: 200 })
  })

  it('rejects bad keys, duplicate keys, unknown types and empty forms', () => {
    expect(parseFormSchema({ fields: [] })).toHaveProperty('error')
    expect(parseFormSchema({ fields: [{ key: 'Bad Key', type: 'text', label: 'A' }] })).toHaveProperty('error')
    expect(parseFormSchema({ fields: [{ key: 'a', type: 'text', label: 'A' }, { key: 'a', type: 'date', label: 'B' }] })).toHaveProperty('error')
    expect(parseFormSchema({ fields: [{ key: 'a', type: 'html', label: 'A' }] })).toHaveProperty('error')
    expect(parseFormSchema({ fields: [{ key: 'a', type: 'select', label: 'A', options: [] }] })).toHaveProperty('error')
  })

  it('never lets a staff field be a signature', () => {
    const result = parseFormSchema({ fields: [{ key: 's', type: 'signature', label: 'S', filledBy: 'staff' }] })
    if (!('schema' in result)) throw new Error(result.error)
    expect(result.schema.fields[0].filledBy).toBeUndefined()
  })
})

describe('parseRequiredDocuments', () => {
  it('derives unique keys and clamps limits', () => {
    const result = parseRequiredDocuments([
      { label: 'Valid IDs', required: true, accept: 'image', maxFiles: 99 },
      { label: 'Valid IDs', accept: 'exe' },
    ])
    if (!('documents' in result)) throw new Error(result.error)
    expect(result.documents[0]).toEqual({ key: 'valid_ids', label: 'Valid IDs', required: true, accept: 'image', maxFiles: 10 })
    expect(result.documents[1].key).not.toBe('valid_ids')
    expect(result.documents[1].accept).toBe('any')
  })

  it('rejects unnamed documents and too many kinds', () => {
    expect(parseRequiredDocuments([{ label: '' }])).toHaveProperty('error')
    expect(parseRequiredDocuments(Array.from({ length: 11 }, (_, index) => ({ label: `Doc ${index}` })))).toHaveProperty('error')
  })
})
