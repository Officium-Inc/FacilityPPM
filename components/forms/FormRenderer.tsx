'use client'

import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import SignaturePad from '@/components/sign-off/SignaturePad'
import { formatFormValue } from '@/lib/forms/format'
import { formatCentavos, formatQty, pricingTotals, qtyLimits } from '@/lib/forms/pricing'
import { isRequired, type FormData, type FormField, type FormSchema, type FormValue } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'

/**
 * A tenant form on screen (D38). `editable` picks whose fields can be changed: the tenant's (filling in), the
 * staff's (deciding) or none (viewing). Fields of the other side are shown read-only; empty staff fields are
 * hidden while a tenant fills in the form.
 */

const INPUT =
  'w-full rounded-lg border px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500 disabled:bg-gray-50 disabled:text-gray-600'

const SPAN: Record<string, string> = { full: 'sm:col-span-6', half: 'sm:col-span-3', third: 'sm:col-span-2' }

interface Props {
  schema: FormSchema
  values: FormData
  onChange?: (key: string, value: FormValue) => void
  errors?: Record<string, string>
  editable: 'tenant' | 'staff' | 'none'
  idPrefix: string
  /** Staff decision panel: show only the staff fields. */
  onlyStaffFields?: boolean
}

function Label({ htmlFor, field, required }: { htmlFor?: string; field: FormField; required: boolean }) {
  const Tag = htmlFor ? 'label' : 'p'
  return (
    <Tag {...(htmlFor ? { htmlFor } : {})} className="mb-1 block text-xs font-medium text-gray-700">
      {field.label}
      {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      {field.filledBy === 'staff' && <span className="ml-1.5 font-normal text-gray-400">(property management)</span>}
    </Tag>
  )
}

export function SignatureField({ value, onChange, disabled }: { value: FormValue | undefined; onChange: (value: string | null) => void; disabled: boolean }) {
  const [redraw, setRedraw] = useState(false)
  const signature = typeof value === 'string' && value ? value : null
  if (signature && !redraw) {
    return (
      <div className="flex items-end gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={signature} alt="Signature" className="h-16 max-w-[16rem] rounded-lg border border-gray-200 bg-white object-contain p-1" />
        {!disabled && (
          <button type="button" className="text-xs font-medium text-gray-500 underline hover:text-gray-700" onClick={() => setRedraw(true)}>
            Sign again
          </button>
        )}
      </div>
    )
  }
  if (disabled) return <p className="text-sm text-gray-400">Not signed</p>
  return <SignaturePad onSignature={(dataUrl) => onChange(dataUrl)} />
}

export function TableField({
  field,
  value,
  onChange,
  disabled,
  idPrefix,
}: {
  field: Extract<FormField, { type: 'table' }>
  value: FormValue | undefined
  onChange: (rows: Array<Record<string, string>>) => void
  disabled: boolean
  idPrefix: string
}) {
  const rows = Array.isArray(value) ? value : []
  const shown = rows.length === 0 && !disabled ? [{}] : rows
  const update = (index: number, key: string, text: string) => {
    const next = shown.map((row, i) => (i === index ? { ...row, [key]: text } : row))
    onChange(next as Array<Record<string, string>>)
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full min-w-[32rem] text-sm">
        <thead>
          <tr className="bg-gray-50 text-left text-xs font-medium text-gray-500">
            <th className="w-10 px-2 py-2 text-center">#</th>
            {field.columns.map((column) => (
              <th key={column.key} className="px-2 py-2">
                {column.label}
                {column.required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
              </th>
            ))}
            {!disabled && <th className="w-10" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {shown.length === 0 ? (
            <tr>
              <td colSpan={field.columns.length + 1} className="px-3 py-3 text-center text-gray-400">No rows</td>
            </tr>
          ) : (
            shown.map((row, index) => (
              <tr key={index}>
                <td className="px-2 py-1.5 text-center text-xs text-gray-400">{index + 1}</td>
                {field.columns.map((column) => (
                  <td key={column.key} className="px-1 py-1">
                    {disabled ? (
                      <span className="block px-2 py-1 text-gray-800">{(row as Record<string, string>)[column.key] ?? ''}</span>
                    ) : (
                      <input
                        className={cn(INPUT, 'border-gray-200 px-2 py-1.5')}
                        value={(row as Record<string, string>)[column.key] ?? ''}
                        inputMode={column.type === 'number' ? 'decimal' : undefined}
                        aria-label={`${column.label}, row ${index + 1}`}
                        id={`${idPrefix}-${field.key}-${index}-${column.key}`}
                        onChange={(event) => update(index, column.key, event.target.value)}
                      />
                    )}
                  </td>
                ))}
                {!disabled && (
                  <td className="px-1 text-center">
                    <button
                      type="button"
                      className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                      aria-label={`Remove row ${index + 1}`}
                      onClick={() => onChange(shown.filter((_, i) => i !== index) as Array<Record<string, string>>)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {!disabled && shown.length < field.maxRows && (
        <button
          type="button"
          className="flex w-full items-center justify-center gap-1.5 border-t border-gray-100 py-2 text-sm font-medium text-green-700 hover:bg-gray-50"
          onClick={() => onChange([...shown, {}] as Array<Record<string, string>>)}
        >
          <Plus className="h-4 w-4" /> Add row <span className="text-xs font-normal text-gray-400">({shown.length}/{field.maxRows})</span>
        </button>
      )}
    </div>
  )
}

/**
 * A pricing table (D38): the items and prices set by the property; the person filling in ticks optional items and
 * changes the quantities the template allows. Amounts and totals follow at once (the server counts them again from
 * the template; the answer only holds quantities and choices).
 */
export function PricingField({
  field,
  value,
  onChange,
  disabled,
  idPrefix,
}: {
  field: Extract<FormField, { type: 'pricing' }>
  value: FormValue | undefined
  onChange: (rows: Array<Record<string, string>>) => void
  disabled: boolean
  idPrefix: string
}) {
  const totals = pricingTotals(field, value)
  // What was typed (kept as typed while editing), by item
  const typed = new Map<string, Record<string, string>>()
  if (Array.isArray(value)) for (const row of value) if (row && typeof row === 'object' && typeof row.item === 'string') typed.set(row.item, row)
  const rows = totals.lines.map((line) => ({ item: line.item.id, qty: typed.get(line.item.id)?.qty ?? formatQty(line.qty), include: line.included ? 'yes' : 'no' }))
  const set = (id: string, patch: Partial<Record<'qty' | 'include', string>>) => onChange(rows.map((row) => (row.item === id ? { ...row, ...patch } : row)))
  const optional = field.items.some((item) => item.optional)
  const columns = 4 + (optional ? 1 : 0) + (field.discount ? 1 : 0)
  const summary: Array<[string, number, boolean?]> = [
    ['Subtotal', totals.subtotal],
    ...(field.discount ? ([['Discount', -totals.discount]] as Array<[string, number]>) : []),
    ...(field.tax ? ([[`${field.tax.label} (${formatQty(field.tax.rate)}%)`, totals.tax]] as Array<[string, number]>) : []),
    ['Total', totals.total, true],
  ]

  return (
    // The id and tabIndex let an error message scroll to the table
    <div id={`${idPrefix}-${field.key}`} tabIndex={-1} className="overflow-x-auto rounded-lg border border-gray-200 focus:outline-none">
      <table className="w-full min-w-[34rem] text-sm">
        <thead>
          <tr className="bg-gray-50 text-left text-xs font-medium text-gray-500">
            {optional && <th className="w-9 px-2 py-2" aria-label="Included" />}
            <th className="px-2 py-2">Item</th>
            <th className="w-28 px-2 py-2 text-right">Unit price</th>
            <th className="w-24 px-2 py-2 text-right">Qty</th>
            {field.discount && <th className="w-16 px-2 py-2 text-right">Disc.</th>}
            <th className="w-32 px-2 py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {totals.lines.map((line) => {
            const { item } = line
            const id = `${idPrefix}-${field.key}-${item.id}`
            const limits = qtyLimits(item)
            return (
              <tr key={item.id} className={cn(!line.included && 'text-gray-400')}>
                {optional && (
                  <td className="px-2 py-2 text-center align-top">
                    {item.optional && (
                      <input
                        type="checkbox"
                        id={`${id}-include`}
                        className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500"
                        checked={line.included}
                        disabled={disabled}
                        aria-label={`Include ${item.name}`}
                        onChange={(event) => set(item.id, { include: event.target.checked ? 'yes' : 'no' })}
                      />
                    )}
                  </td>
                )}
                <td className="px-2 py-2 align-top">
                  <span className={cn('font-medium', line.included ? 'text-gray-900' : 'text-gray-400')}>{item.name}</span>
                  {item.optional && <span className="ml-1.5 text-xs text-gray-400">optional</span>}
                  {item.description && <span className="mt-0.5 block whitespace-pre-line text-xs text-gray-500">{item.description}</span>}
                </td>
                <td className="px-2 py-2 text-right align-top tabular-nums">{formatCentavos(Math.round(item.price * 100))}</td>
                <td className="px-2 py-1.5 text-right align-top tabular-nums">
                  {item.editableQty && !disabled ? (
                    <input
                      type="number"
                      id={id}
                      className={cn(INPUT, 'border-gray-200 px-2 py-1 text-right')}
                      value={rows.find((row) => row.item === item.id)?.qty ?? ''}
                      min={limits.min}
                      max={limits.max}
                      step="any"
                      inputMode="decimal"
                      disabled={!line.included}
                      aria-label={`Quantity of ${item.name} (${formatQty(limits.min)} to ${formatQty(limits.max)})`}
                      onChange={(event) => set(item.id, { qty: event.target.value })}
                    />
                  ) : (
                    <span className="block py-0.5">{formatQty(line.qty)}</span>
                  )}
                </td>
                {field.discount && <td className="px-2 py-2 text-right align-top tabular-nums">{item.discount ? `${formatQty(item.discount)}%` : ''}</td>}
                <td className="px-2 py-2 text-right align-top font-medium tabular-nums">{line.included ? formatCentavos(line.net) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t border-gray-200">
          {summary.map(([label, amount, strong]) => (
            <tr key={label} className={cn(strong && 'border-t border-gray-200 text-base')}>
              <td colSpan={columns - 1} className={cn('px-2 py-1.5 text-right', strong ? 'font-semibold text-gray-900' : 'text-gray-500')}>
                {label}
              </td>
              <td className={cn('px-2 py-1.5 text-right tabular-nums', strong ? 'font-semibold text-gray-900' : 'text-gray-700')}>{formatCentavos(amount)}</td>
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  )
}

export function FieldInput({ field, value, onChange, disabled, id, invalid }: { field: FormField; value: FormValue | undefined; onChange: (value: FormValue) => void; disabled: boolean; id: string; invalid: boolean }) {
  const border = invalid ? 'border-red-400' : 'border-gray-300'
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
  switch (field.type) {
    case 'text':
      return <input id={id} className={cn(INPUT, border)} value={text} maxLength={field.maxLength ?? 200} disabled={disabled} type={field.format === 'email' ? 'email' : field.format === 'phone' ? 'tel' : 'text'} onChange={(event) => onChange(event.target.value)} />
    case 'textarea':
      return <textarea id={id} className={cn(INPUT, border, 'resize-y')} rows={field.lines ?? 3} value={text} maxLength={field.maxLength ?? 4000} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    case 'date':
      return <input id={id} type="date" className={cn(INPUT, border)} value={text} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    case 'time':
      return <input id={id} type="time" className={cn(INPUT, border)} value={text} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    case 'datetime':
      return <input id={id} type="datetime-local" className={cn(INPUT, border)} value={text} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    case 'number':
      return (
        <input
          id={id}
          type="number"
          className={cn(INPUT, border)}
          value={text}
          min={field.min}
          max={field.max}
          step={field.integer ? 1 : 'any'}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
        />
      )
    case 'select':
      return (
        <select id={id} className={cn(INPUT, border)} value={text} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          <option value="">Select…</option>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )
    case 'yes_no':
      return (
        <div className="flex gap-4" role="radiogroup" aria-labelledby={`${id}-label`}>
          {(['yes', 'no'] as const).map((choice) => (
            <label key={choice} className="flex items-center gap-1.5 text-sm text-gray-800">
              <input type="radio" name={id} className="text-green-600 focus:ring-green-500" checked={value === choice} disabled={disabled} onChange={() => onChange(choice)} />
              {choice === 'yes' ? 'Yes' : 'No'}
            </label>
          ))}
        </div>
      )
    case 'checkbox':
      return (
        <label className={cn('flex items-start gap-2 rounded-lg border p-3 text-sm text-gray-700', invalid ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50')}>
          <input id={id} type="checkbox" className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500" checked={value === true} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
          <span className="whitespace-pre-line">{field.statement}</span>
        </label>
      )
    default:
      return null
  }
}

export default function FormRenderer({ schema, values, onChange, errors = {}, editable, idPrefix, onlyStaffFields = false }: Props) {
  const fields = schema.fields.filter((field) => {
    if (onlyStaffFields) return field.filledBy === 'staff'
    // While a tenant fills in the form, staff fields stay out of the way until the property fills them
    if (editable === 'tenant' && field.filledBy === 'staff') return Boolean(values[field.key])
    return true
  })

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-6">
      {fields.map((field) => {
        const id = `${idPrefix}-${field.key}`
        if (field.type === 'section') {
          return (
            <h3 key={field.key} className="border-b border-gray-200 pb-1 pt-2 text-sm font-semibold text-gray-900 sm:col-span-6">
              {field.label}
            </h3>
          )
        }
        const side = field.filledBy === 'staff' ? 'staff' : 'tenant'
        const disabled = editable !== side || !onChange
        const required = !disabled && isRequired(field, values)
        const error = errors[field.key]
        const span = field.type === 'table' || field.type === 'pricing' || field.type === 'checkbox' || field.type === 'textarea' ? 'sm:col-span-6' : SPAN[field.width ?? 'full']
        const set = (value: FormValue) => onChange?.(field.key, value)

        return (
          <div key={field.key} className={span}>
            <Label htmlFor={field.type === 'yes_no' || field.type === 'table' || field.type === 'pricing' || field.type === 'signature' ? undefined : id} field={field} required={required} />
            {field.type === 'yes_no' && <span id={`${id}-label`} className="sr-only">{field.label}</span>}
            {disabled && field.type !== 'table' && field.type !== 'pricing' && field.type !== 'signature' && field.type !== 'checkbox' && field.type !== 'yes_no' ? (
              <p className="min-h-[2.25rem] whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">
                {formatFormValue(field, values[field.key]) || <span className="text-gray-400">—</span>}
              </p>
            ) : field.type === 'table' ? (
              <TableField field={field} value={values[field.key]} onChange={set} disabled={disabled} idPrefix={idPrefix} />
            ) : field.type === 'pricing' ? (
              <PricingField field={field} value={values[field.key]} onChange={set} disabled={disabled} idPrefix={idPrefix} />
            ) : field.type === 'signature' ? (
              <SignatureField value={values[field.key]} onChange={set} disabled={disabled} />
            ) : (
              <FieldInput field={field} value={values[field.key]} onChange={set} disabled={disabled} id={id} invalid={Boolean(error)} />
            )}
            {field.help && !disabled && <p className="mt-1 text-xs text-gray-500">{field.help}</p>}
            {error && (
              <p className="mt-1 text-xs font-medium text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>
        )
      })}
    </div>
  )
}
