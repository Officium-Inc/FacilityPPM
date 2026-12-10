import { KEY_PATTERN, type FieldType, type FormField, type FormSchema, type PrefillBinding, type RequiredDocument } from './schema'

/**
 * The custom form builder's editable model (D38), client-safe. The builder edits this shape; `toSchemaInput()`
 * turns it back into the input `parseFormSchema()` validates on the server, which stays the only gate.
 */

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  section: 'Section heading',
  text: 'Short text',
  textarea: 'Long text',
  date: 'Date',
  time: 'Time',
  datetime: 'Date and time',
  number: 'Number',
  select: 'Choice list',
  yes_no: 'Yes / No',
  checkbox: 'Acknowledgement',
  table: 'Table',
  signature: 'Signature',
  pricing: 'Pricing table',
}

export const PREFILL_LABELS: Record<PrefillBinding, string> = {
  'company.name': 'Company name',
  'company.legal_name': 'Company registered name',
  'company.main_phone': 'Company phone',
  'company.fax': 'Company fax',
  'company.address': 'Company address',
  'company.floors': 'Company floors and units',
  'member.name': 'Name of the person filling in',
  'member.email': 'Email of the person filling in',
  'member.phone': 'Phone of the person filling in',
  'representative.name': 'Authorized representative',
  'representative.phone': 'Representative phone',
  'representative.email': 'Representative email',
  'work_order.number': 'Work order number',
  today: "Today's date",
}

/** Which prefill sources fit a field type. */
export function prefillsFor(type: FieldType): PrefillBinding[] {
  if (type === 'text' || type === 'textarea') return (Object.keys(PREFILL_LABELS) as PrefillBinding[]).filter((key) => key !== 'today')
  if (type === 'date') return ['today']
  return []
}

export const DOCUMENT_ACCEPT_LABELS: Record<RequiredDocument['accept'], string> = {
  any: 'PDF, image or Office file',
  pdf: 'PDF only',
  image: 'Images only',
  office: 'Word or Excel only',
}

export interface BuilderColumn {
  label: string
  type: 'text' | 'number'
  required: boolean
}

export interface BuilderField {
  /** React key only. */
  uid: string
  key: string
  type: FieldType
  label: string
  help: string
  required: boolean
  staff: boolean
  width: 'full' | 'half' | 'third'
  prefill: PrefillBinding | ''
  format: '' | 'email' | 'phone'
  lines: number
  integer: boolean
  min: string
  max: string
  options: string[]
  statement: string
  columns: BuilderColumn[]
  maxRows: number
}

export interface BuilderPage {
  size: 'A4' | 'LEGAL'
  orientation: 'portrait' | 'landscape'
  serial: string
}

let uidCounter = 0
function uid() {
  uidCounter += 1
  return `f${Date.now().toString(36)}${uidCounter}`
}

/** A key that is not taken yet: field_1, field_2 … (keys never change once a field exists). */
export function nextFieldKey(fields: Array<Pick<BuilderField, 'key'>>) {
  const taken = new Set(fields.map((field) => field.key))
  let n = fields.length + 1
  while (taken.has(`field_${n}`)) n += 1
  return `field_${n}`
}

export function newBuilderField(type: FieldType, fields: Array<Pick<BuilderField, 'key'>>): BuilderField {
  return {
    uid: uid(),
    key: nextFieldKey(fields),
    type,
    label: type === 'section' ? 'New section' : type === 'signature' ? 'Signature' : '',
    help: '',
    required: type !== 'section',
    staff: false,
    width: type === 'date' || type === 'time' || type === 'number' ? 'half' : 'full',
    prefill: '',
    format: '',
    lines: 3,
    integer: false,
    min: '',
    max: '',
    options: type === 'select' ? ['Option 1', 'Option 2'] : [],
    statement: '',
    columns: type === 'table' ? [{ label: 'Description', type: 'text', required: true }, { label: 'Quantity', type: 'number', required: false }] : [],
    maxRows: 10,
  }
}

export function toBuilderFields(fields: FormField[]): BuilderField[] {
  return fields.map((field) => ({
    uid: uid(),
    key: field.key,
    type: field.type,
    label: field.label,
    help: field.help ?? '',
    required: Boolean(field.required),
    staff: field.filledBy === 'staff',
    width: field.width ?? 'full',
    prefill: field.prefill ?? '',
    format: field.type === 'text' ? field.format ?? '' : '',
    lines: field.type === 'textarea' ? field.lines ?? 3 : 3,
    integer: field.type === 'number' ? Boolean(field.integer) : false,
    min: field.type === 'number' && field.min !== undefined ? String(field.min) : '',
    max: field.type === 'number' && field.max !== undefined ? String(field.max) : '',
    options: field.type === 'select' ? field.options.map((option) => option.label) : [],
    statement: field.type === 'checkbox' ? field.statement : '',
    columns: field.type === 'table' ? field.columns.map((column) => ({ label: column.label, type: column.type, required: Boolean(column.required) })) : [],
    maxRows: field.type === 'table' ? field.maxRows : 10,
  }))
}

export function toBuilderPage(schema: Pick<FormSchema, 'page' | 'serial'> | null): BuilderPage {
  return { size: schema?.page.size ?? 'A4', orientation: schema?.page.orientation ?? 'portrait', serial: schema?.serial?.label ?? '' }
}

function numberOrUndefined(value: string) {
  if (value.trim() === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** The builder's state as the PATCH `draftSchema` input (validated again by `parseFormSchema()`). */
export function toSchemaInput(fields: BuilderField[], page: BuilderPage) {
  return {
    schemaVersion: 1,
    layout: 'generic',
    page: { size: page.size, orientation: page.orientation },
    ...(page.serial.trim() ? { serial: { label: page.serial.trim() } } : {}),
    fields: fields.map((field) => {
      const base: Record<string, unknown> = {
        key: KEY_PATTERN.test(field.key) ? field.key : 'invalid',
        type: field.type,
        label: field.label.trim(),
        ...(field.help.trim() ? { help: field.help.trim() } : {}),
        ...(field.required && field.type !== 'section' ? { required: true } : {}),
        ...(field.staff && field.type !== 'section' && field.type !== 'signature' ? { filledBy: 'staff' } : {}),
        ...(field.prefill && prefillsFor(field.type).includes(field.prefill) ? { prefill: field.prefill } : {}),
        ...(field.width !== 'full' ? { width: field.width } : {}),
      }
      switch (field.type) {
        case 'text':
          return { ...base, ...(field.format ? { format: field.format } : {}) }
        case 'textarea':
          return { ...base, lines: field.lines }
        case 'number':
          return { ...base, ...(field.integer ? { integer: true } : {}), min: numberOrUndefined(field.min), max: numberOrUndefined(field.max) }
        case 'select':
          return { ...base, options: field.options.map((label) => ({ label: label.trim() })) }
        case 'checkbox':
          return { ...base, statement: field.statement.trim() }
        case 'table':
          return { ...base, columns: field.columns.map((column) => ({ label: column.label.trim(), type: column.type, ...(column.required ? { required: true } : {}) })), maxRows: field.maxRows }
        default:
          return base
      }
    }),
  }
}

/** The fields as a schema for the live preview (FormRenderer), before the server validates them. */
export function previewSchema(fields: BuilderField[], page: BuilderPage): FormSchema {
  const input = toSchemaInput(fields, page)
  return {
    schemaVersion: 1,
    layout: 'generic',
    page: input.page as FormSchema['page'],
    fields: (input.fields as Array<Record<string, unknown>>).map((field, index) => {
      const source = fields[index]
      const label = (field.label as string) || 'Untitled field'
      if (source.type === 'select') return { ...field, label, options: source.options.map((option, i) => ({ value: `o${i + 1}`, label: option || `Option ${i + 1}` })) } as FormField
      if (source.type === 'table') {
        return { ...field, label, columns: source.columns.map((column, i) => ({ key: `c${i + 1}`, label: column.label || `Column ${i + 1}`, type: column.type, required: column.required })), maxRows: source.maxRows } as FormField
      }
      if (source.type === 'checkbox') return { ...field, label, statement: source.statement || label } as FormField
      return { ...field, label } as FormField
    }),
  }
}
