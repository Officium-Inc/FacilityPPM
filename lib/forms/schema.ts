/**
 * Tenant form definitions and data (D38). A form is a list of fields (with required flags, conditional
 * requirements and rules) and a PDF layout. Built-in forms reproduce the property's paper forms; custom forms are
 * built in the Admin Portal and print in a generic layout. Pure and client-safe: the form renderer, the API routes
 * and the PDFs share it.
 */

import type { FormDocument } from './document'
import { cleanPricingValue, pricingChosen, type PricingItem, type PricingTax } from './pricing'

/** Field types of the field-list builder. */
export const FIELD_TYPES = ['section', 'text', 'textarea', 'date', 'time', 'datetime', 'number', 'select', 'yes_no', 'checkbox', 'table', 'signature'] as const
/** All field types: the builder's, and pricing tables (document forms only). */
export type FieldType = (typeof FIELD_TYPES)[number] | 'pricing'

export const PREFILL_BINDINGS = [
  'company.name',
  'company.legal_name',
  'company.main_phone',
  'company.fax',
  'company.address',
  'company.floors',
  'member.name',
  'member.email',
  'member.phone',
  'representative.name',
  'representative.phone',
  'representative.email',
  'work_order.number',
  'today',
] as const
export type PrefillBinding = (typeof PREFILL_BINDINGS)[number]

export type Condition = { anyYes: string[] } | { equals: { key: string; value: string | boolean } } | { filled: string }

interface BaseField {
  /** Stable key (`^[a-z][a-z0-9_]{0,39}$`): layouts and stored data use it; never rename a published key. */
  key: string
  type: FieldType
  label: string
  help?: string
  required?: boolean
  requiredIf?: Condition
  prefill?: PrefillBinding
  /** Staff fields are filled by the reviewer when deciding (e.g. "Operator", "Issued by"). */
  filledBy?: 'tenant' | 'staff'
  /** Built-in core fields: always required, cannot be made optional. */
  locked?: boolean
  width?: 'full' | 'half' | 'third'
}

export interface TableColumn {
  key: string
  label: string
  type: 'text' | 'number'
  required?: boolean
  /** Relative width in the PDF. */
  width?: number
}

export type FormField =
  | (BaseField & { type: 'section' })
  | (BaseField & { type: 'text'; maxLength?: number; format?: 'phone' | 'email' })
  | (BaseField & { type: 'textarea'; maxLength?: number; lines?: number })
  | (BaseField & { type: 'date' | 'time' | 'datetime' })
  | (BaseField & { type: 'number'; min?: number; max?: number; integer?: boolean })
  | (BaseField & { type: 'select'; options: Array<{ value: string; label: string }> })
  | (BaseField & { type: 'yes_no' })
  | (BaseField & { type: 'checkbox'; statement: string })
  | (BaseField & { type: 'table'; columns: TableColumn[]; minRows?: number; maxRows: number; pdfRows?: number })
  | (BaseField & { type: 'signature' })
  /** A pricing table (lib/forms/pricing.ts): the answer holds quantities and included items, never prices. */
  | (BaseField & { type: 'pricing'; items: PricingItem[]; discount?: true; tax?: PricingTax })

export type FormRule =
  | { type: 'dateRangeMaxDays'; start: string; end: string; maxDays: number; message: string }
  | { type: 'order'; start: string; end: string; message: string }

export type FormLayout = 'elevator_request' | 'hot_work_permit' | 'tools_equipment_entry' | 'workers_access_permit' | 'generic' | 'document'

export interface FormSchema {
  schemaVersion: 1
  layout: FormLayout
  page: { size: 'A4' | 'LEGAL'; orientation: 'portrait' | 'landscape' }
  /** For document forms, extracted from `document` (lib/forms/document.ts). */
  fields: FormField[]
  /** Document forms (layout `document`): the form written as a document with fields in it. */
  document?: FormDocument
  rules?: FormRule[]
  /** A control number printed on the form (paper series). */
  serial?: { label: string }
  /** Dates shown on the tenant's calendar once submitted. */
  calendar?: { dateField: string; endDateField?: string; label: string }
}

export interface RequiredDocument {
  key: string
  label: string
  required: boolean
  accept: 'pdf' | 'image' | 'office' | 'any'
  maxFiles: number
}

export type FormValue = string | boolean | number | Array<Record<string, string>> | null
export type FormData = Record<string, FormValue>

export const SCHEMA_LIMITS = { fields: 80, options: 50, columns: 8, rows: 50, label: 200, help: 500, statement: 2000 }
export const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/
export const MAX_SIGNATURE_LENGTH = 300_000
const PNG_DATA_URL = 'data:image/png;base64,'
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function isValidSignature(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PNG_DATA_URL) && value.length <= MAX_SIGNATURE_LENGTH && /^[A-Za-z0-9+/=]+$/.test(value.slice(PNG_DATA_URL.length))
}

export function isValueField(field: FormField) {
  return field.type !== 'section'
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Whether a field holds a value (empty strings, unchecked boxes and empty tables do not). */
export function hasValue(value: FormValue | undefined) {
  if (value === null || value === undefined) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value)
  return value.length > 0
}

function conditionHolds(condition: Condition, data: FormData) {
  if ('anyYes' in condition) return condition.anyYes.some((key) => data[key] === 'yes')
  if ('equals' in condition) return data[condition.equals.key] === condition.equals.value
  return hasValue(data[condition.filled])
}

/** Whether a field must be filled given the other answers. */
export function isRequired(field: FormField, data: FormData) {
  if (field.type === 'section') return false
  if (field.required || field.locked) return true
  return field.requiredIf ? conditionHolds(field.requiredIf, data) : false
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DATETIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/

function validDate(value: string) {
  if (!DATE.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** Cleans one value for its field; returns null when empty or invalid (errors are reported separately). */
function cleanValue(field: FormField, raw: unknown): { value: FormValue; error?: string } {
  switch (field.type) {
    case 'section':
      return { value: null }
    case 'text': {
      const value = text(raw, field.maxLength ?? 200)
      if (value && field.format === 'email' && !EMAIL_PATTERN.test(value)) return { value, error: 'Enter a valid email.' }
      if (value && field.format === 'phone' && !/^[0-9+()\-.\s/]{3,40}$/.test(value)) return { value, error: 'Enter a valid phone number.' }
      return { value: value || null }
    }
    case 'textarea': {
      const value = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n').trim().slice(0, field.maxLength ?? 4000) : ''
      return { value: value || null }
    }
    case 'date': {
      const value = text(raw, 10)
      if (!value) return { value: null }
      return validDate(value) ? { value } : { value: null, error: 'Enter a valid date.' }
    }
    case 'time': {
      const value = text(raw, 5)
      if (!value) return { value: null }
      return TIME.test(value) ? { value } : { value: null, error: 'Enter a valid time.' }
    }
    case 'datetime': {
      const value = text(raw, 16)
      if (!value) return { value: null }
      return DATETIME.test(value) && validDate(value.slice(0, 10)) ? { value } : { value: null, error: 'Enter a valid date and time.' }
    }
    case 'number': {
      if (raw === '' || raw === null || raw === undefined) return { value: null }
      const value = typeof raw === 'number' ? raw : Number(String(raw).trim())
      if (!Number.isFinite(value)) return { value: null, error: 'Enter a number.' }
      if (field.integer && !Number.isInteger(value)) return { value: null, error: 'Enter a whole number.' }
      if (field.min !== undefined && value < field.min) return { value: null, error: `Enter at least ${field.min}.` }
      if (field.max !== undefined && value > field.max) return { value: null, error: `Enter at most ${field.max}.` }
      return { value }
    }
    case 'select': {
      const value = text(raw, 200)
      if (!value) return { value: null }
      return field.options.some((option) => option.value === value) ? { value } : { value: null, error: 'Choose one of the options.' }
    }
    case 'yes_no': {
      return raw === 'yes' || raw === 'no' ? { value: raw } : { value: null }
    }
    case 'checkbox':
      return { value: raw === true }
    case 'signature': {
      if (raw === null || raw === undefined || raw === '') return { value: null }
      return isValidSignature(raw) ? { value: raw } : { value: null, error: 'The signature is not valid. Sign again.' }
    }
    case 'table': {
      if (!Array.isArray(raw)) return { value: [] }
      const rows: Array<Record<string, string>> = []
      for (const item of raw.slice(0, field.maxRows)) {
        if (!isObject(item)) continue
        const row: Record<string, string> = {}
        for (const column of field.columns) {
          const value = text(item[column.key], column.type === 'number' ? 20 : 300)
          if (value) row[column.key] = value
        }
        if (Object.keys(row).length) rows.push(row)
      }
      return { value: rows }
    }
    case 'pricing':
      return cleanPricingValue(field, raw)
  }
}

export interface ValidationResult {
  data: FormData
  /** Field key (or `_form` for rules) → message. */
  errors: Record<string, string>
}

/**
 * Cleans form data for a schema. `mode: 'draft'` keeps partial answers (reporting only invalid values);
 * `'submit'` also requires every required field and checks the rules. Tenants never write staff fields; staff
 * (deciding) write only staff fields, merged into `base`.
 */
export function validateFormData(
  schema: FormSchema,
  input: unknown,
  options: { mode: 'draft' | 'submit'; actor: 'tenant' | 'staff'; base?: FormData }
): ValidationResult {
  const raw = isObject(input) ? input : {}
  const data: FormData = {}
  const errors: Record<string, string> = {}

  for (const field of schema.fields) {
    if (!isValueField(field)) continue
    const staffField = field.filledBy === 'staff'
    const writable = options.actor === 'staff' ? staffField : !staffField
    if (!writable) {
      // Keep what the other side filled
      const kept = options.base?.[field.key]
      if (kept !== undefined && kept !== null) data[field.key] = kept
      continue
    }
    const { value, error } = cleanValue(field, raw[field.key])
    if (error) errors[field.key] = error
    // Tables always hold a (possibly empty) list, pricing tables a row per item; other empty values are left out
    if (field.type === 'table' || field.type === 'pricing' || value !== null) data[field.key] = value
  }

  if (options.mode === 'submit') {
    for (const field of schema.fields) {
      if (!isValueField(field) || errors[field.key]) continue
      const staffField = field.filledBy === 'staff'
      if ((options.actor === 'staff') !== staffField) continue
      if (isRequired(field, data) && !hasValue(data[field.key])) {
        errors[field.key] = field.type === 'checkbox' ? 'Please confirm.' : field.type === 'signature' ? 'Please sign.' : 'Required.'
      }
      if (field.type === 'pricing' && isRequired(field, data) && !pricingChosen(field, data[field.key])) errors[field.key] ??= 'Choose at least one item.'
      if (field.type === 'table') {
        const rows = (data[field.key] as Array<Record<string, string>> | undefined) ?? []
        const min = field.minRows ?? (isRequired(field, data) ? 1 : 0)
        if (rows.length < min) errors[field.key] = `Add at least ${min} row${min === 1 ? '' : 's'}.`
        rows.forEach((row, index) => {
          for (const column of field.columns) {
            if (column.required && !row[column.key]) errors[field.key] ??= `Row ${index + 1}: ${column.label} is required.`
            if (column.type === 'number' && row[column.key] && !Number.isFinite(Number(row[column.key]))) {
              errors[field.key] ??= `Row ${index + 1}: ${column.label} must be a number.`
            }
          }
        })
      }
    }
    if (options.actor === 'tenant') {
      for (const rule of schema.rules ?? []) {
        const start = data[rule.start]
        const end = data[rule.end]
        if (typeof start !== 'string' || typeof end !== 'string') continue
        if (rule.type === 'order' && end < start) errors[rule.end] ??= rule.message
        if (rule.type === 'dateRangeMaxDays' && validDate(start) && validDate(end)) {
          const days = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000
          if (days > rule.maxDays) errors[rule.end] ??= rule.message
        }
      }
    }
  }

  return { data: options.base && options.actor === 'staff' ? { ...options.base, ...data } : data, errors }
}

export interface PrefillContext {
  company: { name: string; legal_name?: string | null; main_phone?: string | null; fax?: string | null; business_address?: string | null; floors: string[] }
  member: { name: string; email: string; phone?: string | null }
  representative?: { name: string; phone?: string | null; email?: string | null } | null
  workOrderNumber?: string | null
  /** `YYYY-MM-DD` (PHT). */
  today: string
}

function prefillValue(binding: PrefillBinding, context: PrefillContext): string | null {
  switch (binding) {
    case 'company.name':
      return context.company.name
    case 'company.legal_name':
      return context.company.legal_name ?? context.company.name
    case 'company.main_phone':
      return context.company.main_phone ?? null
    case 'company.fax':
      return context.company.fax ?? null
    case 'company.address':
      return context.company.business_address ?? null
    case 'company.floors':
      return context.company.floors.join(', ') || null
    case 'member.name':
      return context.member.name
    case 'member.email':
      return context.member.email
    case 'member.phone':
      return context.member.phone ?? null
    case 'representative.name':
      return context.representative?.name ?? null
    case 'representative.phone':
      return context.representative?.phone ?? null
    case 'representative.email':
      return context.representative?.email ?? null
    case 'work_order.number':
      return context.workOrderNumber ?? null
    case 'today':
      return context.today
  }
}

/** Initial data of a new form: fields with a prefill binding get the company's and member's details. */
export function applyPrefill(schema: FormSchema, context: PrefillContext, existing: FormData = {}): FormData {
  const data: FormData = { ...existing }
  for (const field of schema.fields) {
    if (!field.prefill || hasValue(data[field.key])) continue
    const value = prefillValue(field.prefill, context)
    if (value) data[field.key] = value
  }
  return data
}

/** A control number as printed: prefix + zero-padded number (`3819`, `WAP-0014078`). */
export function formatControlNo(value: number | bigint, options: { prefix?: string; digits?: number } = {}) {
  const digits = Math.min(10, Math.max(3, options.digits ?? 4))
  return `${options.prefix ? `${options.prefix}-` : ''}${String(value).padStart(digits, '0')}`
}

export interface SchemaOverrides {
  /** Field key → required (only for fields that are not locked or staff-filled). */
  required?: Record<string, boolean>
}

/** A built-in schema with the property's required-field choices applied (locked fields stay required). */
export function applyOverrides(schema: FormSchema, overrides: SchemaOverrides | null | undefined): FormSchema {
  const required = overrides?.required ?? {}
  return {
    ...schema,
    fields: schema.fields.map((field) =>
      field.locked || field.type === 'section' || field.filledBy === 'staff' || !(field.key in required)
        ? field
        : { ...field, required: Boolean(required[field.key]) }
    ),
  }
}

/** Validates the required documents of a template (admin settings). */
export function parseRequiredDocuments(value: unknown): { documents: RequiredDocument[] } | { error: string } {
  if (!Array.isArray(value)) return { error: 'Invalid supporting documents.' }
  if (value.length > 10) return { error: 'Ask for at most 10 kinds of supporting documents.' }
  const documents: RequiredDocument[] = []
  const keys = new Set<string>()
  for (const item of value) {
    if (!isObject(item)) return { error: 'Invalid supporting documents.' }
    const label = text(item.label, 120)
    if (!label) return { error: 'Name each supporting document.' }
    let key = text(item.key, 40).toLowerCase()
    if (!KEY_PATTERN.test(key)) key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'document'
    if (!/^[a-z]/.test(key)) key = `d_${key}`.slice(0, 40)
    while (keys.has(key)) key = `${key.slice(0, 36)}_${keys.size}`
    keys.add(key)
    const accept = item.accept === 'pdf' || item.accept === 'image' || item.accept === 'office' ? item.accept : 'any'
    const maxFiles = Number.isInteger(item.maxFiles) ? Math.min(10, Math.max(1, item.maxFiles as number)) : 3
    documents.push({ key, label, required: item.required === true, accept, maxFiles })
  }
  return { documents }
}

/**
 * Validates a custom form built in the Admin Portal (the builder's whitelist). Built-in forms never pass
 * through here: their fields come from code (lib/forms/builtin.ts).
 */
export function parseFormSchema(value: unknown): { schema: FormSchema } | { error: string } {
  if (!isObject(value)) return { error: 'Invalid form.' }
  if (!Array.isArray(value.fields)) return { error: 'Add the form’s fields.' }
  if (value.fields.length === 0) return { error: 'Add at least one field.' }
  if (value.fields.length > SCHEMA_LIMITS.fields) return { error: `A form can have at most ${SCHEMA_LIMITS.fields} fields.` }
  const page = isObject(value.page) ? value.page : {}
  const keys = new Set<string>()
  const fields: FormField[] = []

  for (const raw of value.fields) {
    if (!isObject(raw)) return { error: 'Invalid field.' }
    const type = raw.type
    if (typeof type !== 'string' || !(FIELD_TYPES as readonly string[]).includes(type)) return { error: 'Unknown field type.' }
    const key = text(raw.key, 40)
    if (!KEY_PATTERN.test(key)) return { error: `Invalid field key "${key}". Use lowercase letters, digits and underscores.` }
    if (keys.has(key)) return { error: `The field key "${key}" is used twice.` }
    keys.add(key)
    const label = text(raw.label, SCHEMA_LIMITS.label)
    if (!label) return { error: 'Every field needs a label.' }
    const base = {
      key,
      label,
      ...(text(raw.help, SCHEMA_LIMITS.help) ? { help: text(raw.help, SCHEMA_LIMITS.help) } : {}),
      ...(raw.required === true && type !== 'section' ? { required: true } : {}),
      ...(raw.filledBy === 'staff' && type !== 'section' && type !== 'signature' ? { filledBy: 'staff' as const } : {}),
      ...(typeof raw.prefill === 'string' && (PREFILL_BINDINGS as readonly string[]).includes(raw.prefill) ? { prefill: raw.prefill as PrefillBinding } : {}),
      ...(raw.width === 'half' || raw.width === 'third' ? { width: raw.width as 'half' | 'third' } : {}),
    }
    switch (type) {
      case 'section':
      case 'date':
      case 'time':
      case 'datetime':
      case 'yes_no':
      case 'signature':
        fields.push({ ...base, type } as FormField)
        break
      case 'text':
        fields.push({ ...base, type, maxLength: 200, ...(raw.format === 'email' || raw.format === 'phone' ? { format: raw.format } : {}) })
        break
      case 'textarea':
        fields.push({ ...base, type, maxLength: 4000, lines: Number.isInteger(raw.lines) ? Math.min(12, Math.max(2, raw.lines as number)) : 3 })
        break
      case 'number':
        fields.push({
          ...base,
          type,
          ...(raw.integer === true ? { integer: true } : {}),
          ...(typeof raw.min === 'number' && Number.isFinite(raw.min) ? { min: raw.min } : {}),
          ...(typeof raw.max === 'number' && Number.isFinite(raw.max) ? { max: raw.max } : {}),
        })
        break
      case 'select': {
        if (!Array.isArray(raw.options) || raw.options.length === 0) return { error: `Add the options of "${label}".` }
        if (raw.options.length > SCHEMA_LIMITS.options) return { error: `"${label}" has too many options.` }
        const options = raw.options.map((option) => text(isObject(option) ? option.label : option, 120)).filter(Boolean)
        if (options.length !== raw.options.length) return { error: `Every option of "${label}" needs a name.` }
        fields.push({ ...base, type, options: options.map((optionLabel, index) => ({ value: `o${index + 1}`, label: optionLabel })) })
        break
      }
      case 'checkbox': {
        const statement = text(raw.statement, SCHEMA_LIMITS.statement) || label
        fields.push({ ...base, type, statement })
        break
      }
      case 'table': {
        if (!Array.isArray(raw.columns) || raw.columns.length === 0) return { error: `Add the columns of "${label}".` }
        if (raw.columns.length > SCHEMA_LIMITS.columns) return { error: `"${label}" has too many columns.` }
        const columns: TableColumn[] = []
        for (const [index, column] of raw.columns.entries()) {
          const columnLabel = text(isObject(column) ? column.label : column, 80)
          if (!columnLabel) return { error: `Every column of "${label}" needs a name.` }
          columns.push({
            key: `c${index + 1}`,
            label: columnLabel,
            type: isObject(column) && column.type === 'number' ? 'number' : 'text',
            ...(isObject(column) && column.required === true ? { required: true } : {}),
          })
        }
        const maxRows = Number.isInteger(raw.maxRows) ? Math.min(SCHEMA_LIMITS.rows, Math.max(1, raw.maxRows as number)) : 10
        fields.push({ ...base, type, columns, maxRows, pdfRows: Math.min(maxRows, 15) })
        break
      }
    }
  }

  return {
    schema: {
      schemaVersion: 1,
      layout: 'generic',
      page: { size: page.size === 'LEGAL' ? 'LEGAL' : 'A4', orientation: page.orientation === 'landscape' ? 'landscape' : 'portrait' },
      fields,
      ...(isObject(value.serial) && text(value.serial.label, 20) ? { serial: { label: text(value.serial.label, 20) } } : {}),
    },
  }
}
