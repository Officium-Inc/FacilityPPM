'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react'
import {
  FIELD_TYPE_LABELS,
  PREFILL_LABELS,
  newBuilderField,
  prefillsFor,
  type BuilderColumn,
  type BuilderField,
  type BuilderPage,
} from '@/lib/forms/builder'
import { FIELD_TYPES, SCHEMA_LIMITS, type FieldType } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'

/**
 * The custom form builder (D38): add, edit, move and remove fields, and choose the printed page. No drag and
 * drop; the arrows move a field. The server validates the result again (parseFormSchema).
 */

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'
const SMALL_LABEL = 'mb-1 block text-xs font-medium text-gray-600'

interface Props {
  fields: BuilderField[]
  page: BuilderPage
  onChange: (fields: BuilderField[]) => void
  onPageChange: (page: BuilderPage) => void
  disabled?: boolean
}

function Check({ id, checked, onChange, label, disabled }: { id: string; checked: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-gray-700">
      <input id={id} type="checkbox" className="rounded border-gray-300 text-green-600 focus:ring-green-500" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )
}

function ColumnsEditor({ columns, onChange, id, disabled }: { columns: BuilderColumn[]; onChange: (columns: BuilderColumn[]) => void; id: string; disabled?: boolean }) {
  const update = (index: number, patch: Partial<BuilderColumn>) => onChange(columns.map((column, i) => (i === index ? { ...column, ...patch } : column)))
  return (
    <div className="space-y-2">
      <p className={SMALL_LABEL}>Columns</p>
      {columns.map((column, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <input className={cn(INPUT, 'min-w-[10rem] flex-1')} value={column.label} maxLength={80} disabled={disabled} aria-label={`Column ${index + 1} name`} placeholder={`Column ${index + 1}`} onChange={(event) => update(index, { label: event.target.value })} />
          <select className={cn(INPUT, 'w-auto')} value={column.type} disabled={disabled} aria-label={`Column ${index + 1} type`} onChange={(event) => update(index, { type: event.target.value as BuilderColumn['type'] })}>
            <option value="text">Text</option>
            <option value="number">Number</option>
          </select>
          <Check id={`${id}-col-${index}-req`} checked={column.required} onChange={(value) => update(index, { required: value })} label="Required" disabled={disabled} />
          <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600 disabled:opacity-40" aria-label={`Remove column ${index + 1}`} disabled={disabled || columns.length <= 1} onClick={() => onChange(columns.filter((_, i) => i !== index))}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      {columns.length < SCHEMA_LIMITS.columns && (
        <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-green-700 hover:underline disabled:opacity-40" disabled={disabled} onClick={() => onChange([...columns, { label: '', type: 'text', required: false }])}>
          <Plus className="h-3.5 w-3.5" /> Add column
        </button>
      )}
    </div>
  )
}

function FieldEditor({ field, onChange, disabled }: { field: BuilderField; onChange: (patch: Partial<BuilderField>) => void; disabled?: boolean }) {
  const id = `builder-${field.uid}`
  const prefills = prefillsFor(field.type)
  const sized = !['section', 'textarea', 'checkbox', 'table'].includes(field.type)
  return (
    <div className="grid gap-4 border-t border-gray-100 px-4 pb-4 pt-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-label`} className={SMALL_LABEL}>{field.type === 'section' ? 'Heading' : 'Label'}</label>
        <input id={`${id}-label`} className={INPUT} value={field.label} maxLength={SCHEMA_LIMITS.label} disabled={disabled} onChange={(event) => onChange({ label: event.target.value })} />
      </div>
      {field.type !== 'section' && (
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-help`} className={SMALL_LABEL}>Help text <span className="font-normal text-gray-400">(optional)</span></label>
          <input id={`${id}-help`} className={INPUT} value={field.help} maxLength={SCHEMA_LIMITS.help} disabled={disabled} onChange={(event) => onChange({ help: event.target.value })} />
        </div>
      )}
      {field.type === 'checkbox' && (
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-statement`} className={SMALL_LABEL}>Statement the tenant agrees to</label>
          <textarea id={`${id}-statement`} rows={3} className={cn(INPUT, 'resize-y')} value={field.statement} maxLength={SCHEMA_LIMITS.statement} disabled={disabled} onChange={(event) => onChange({ statement: event.target.value })} />
        </div>
      )}
      {field.type === 'select' && (
        <div className="sm:col-span-2">
          <label htmlFor={`${id}-options`} className={SMALL_LABEL}>Choices <span className="font-normal text-gray-400">(one per line)</span></label>
          <textarea
            id={`${id}-options`}
            rows={Math.min(8, Math.max(3, field.options.length + 1))}
            className={cn(INPUT, 'resize-y')}
            value={field.options.join('\n')}
            disabled={disabled}
            onChange={(event) => onChange({ options: event.target.value.split('\n').slice(0, SCHEMA_LIMITS.options) })}
            onBlur={() => onChange({ options: field.options.map((option) => option.trim()).filter(Boolean) })}
          />
        </div>
      )}
      {field.type === 'table' && (
        <>
          <div className="sm:col-span-2">
            <ColumnsEditor id={id} columns={field.columns} onChange={(columns) => onChange({ columns })} disabled={disabled} />
          </div>
          <div>
            <label htmlFor={`${id}-rows`} className={SMALL_LABEL}>Most rows</label>
            <input id={`${id}-rows`} type="number" min={1} max={SCHEMA_LIMITS.rows} className={INPUT} value={field.maxRows} disabled={disabled} onChange={(event) => onChange({ maxRows: Math.min(SCHEMA_LIMITS.rows, Math.max(1, Number(event.target.value) || 1)) })} />
          </div>
        </>
      )}
      {field.type === 'text' && (
        <div>
          <label htmlFor={`${id}-format`} className={SMALL_LABEL}>Format</label>
          <select id={`${id}-format`} className={INPUT} value={field.format} disabled={disabled} onChange={(event) => onChange({ format: event.target.value as BuilderField['format'] })}>
            <option value="">Any text</option>
            <option value="email">Email address</option>
            <option value="phone">Phone number</option>
          </select>
        </div>
      )}
      {field.type === 'textarea' && (
        <div>
          <label htmlFor={`${id}-lines`} className={SMALL_LABEL}>Lines on the PDF</label>
          <input id={`${id}-lines`} type="number" min={2} max={12} className={INPUT} value={field.lines} disabled={disabled} onChange={(event) => onChange({ lines: Math.min(12, Math.max(2, Number(event.target.value) || 3)) })} />
        </div>
      )}
      {field.type === 'number' && (
        <div className="grid grid-cols-2 gap-2 sm:col-span-2 sm:grid-cols-3">
          <div>
            <label htmlFor={`${id}-min`} className={SMALL_LABEL}>Lowest</label>
            <input id={`${id}-min`} type="number" className={INPUT} value={field.min} disabled={disabled} onChange={(event) => onChange({ min: event.target.value })} />
          </div>
          <div>
            <label htmlFor={`${id}-max`} className={SMALL_LABEL}>Highest</label>
            <input id={`${id}-max`} type="number" className={INPUT} value={field.max} disabled={disabled} onChange={(event) => onChange({ max: event.target.value })} />
          </div>
          <div className="flex items-end pb-2">
            <Check id={`${id}-int`} checked={field.integer} onChange={(value) => onChange({ integer: value })} label="Whole numbers" disabled={disabled} />
          </div>
        </div>
      )}
      {prefills.length > 0 && (
        <div>
          <label htmlFor={`${id}-prefill`} className={SMALL_LABEL}>Fill in automatically</label>
          <select id={`${id}-prefill`} className={INPUT} value={field.prefill} disabled={disabled || field.staff} onChange={(event) => onChange({ prefill: event.target.value as BuilderField['prefill'] })}>
            <option value="">No</option>
            {prefills.map((key) => (
              <option key={key} value={key}>{PREFILL_LABELS[key]}</option>
            ))}
          </select>
        </div>
      )}
      {sized && (
        <div>
          <label htmlFor={`${id}-width`} className={SMALL_LABEL}>Width</label>
          <select id={`${id}-width`} className={INPUT} value={field.width} disabled={disabled} onChange={(event) => onChange({ width: event.target.value as BuilderField['width'] })}>
            <option value="full">Full line</option>
            <option value="half">Half</option>
            <option value="third">Third</option>
          </select>
        </div>
      )}
      {field.type !== 'section' && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 sm:col-span-2">
          <Check id={`${id}-required`} checked={field.required} onChange={(value) => onChange({ required: value })} label="Required" disabled={disabled} />
          {field.type !== 'signature' && (
            <Check id={`${id}-staff`} checked={field.staff} onChange={(value) => onChange({ staff: value, ...(value ? { prefill: '' } : {}) })} label="Filled in by the property management when reviewing" disabled={disabled} />
          )}
        </div>
      )}
    </div>
  )
}

export default function FieldBuilder({ fields, page, onChange, onPageChange, disabled }: Props) {
  const [open, setOpen] = useState<string | null>(fields[0]?.uid ?? null)
  const [adding, setAdding] = useState<FieldType>('text')

  const move = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= fields.length) return
    const next = [...fields]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="builder-page-size" className={SMALL_LABEL}>Paper</label>
          <select id="builder-page-size" className={INPUT} value={page.size} disabled={disabled} onChange={(event) => onPageChange({ ...page, size: event.target.value as BuilderPage['size'] })}>
            <option value="A4">A4</option>
            <option value="LEGAL">Legal (8.5 × 14 in)</option>
          </select>
        </div>
        <div>
          <label htmlFor="builder-page-orientation" className={SMALL_LABEL}>Orientation</label>
          <select id="builder-page-orientation" className={INPUT} value={page.orientation} disabled={disabled} onChange={(event) => onPageChange({ ...page, orientation: event.target.value as BuilderPage['orientation'] })}>
            <option value="portrait">Portrait</option>
            <option value="landscape">Landscape</option>
          </select>
        </div>
        <div>
          <label htmlFor="builder-serial" className={SMALL_LABEL}>Control number label</label>
          <input id="builder-serial" className={INPUT} value={page.serial} maxLength={20} disabled={disabled} placeholder="No." onChange={(event) => onPageChange({ ...page, serial: event.target.value })} />
        </div>
      </div>

      <ol className="space-y-2">
        {fields.map((field, index) => {
          const expanded = open === field.uid
          return (
            <li key={field.uid} className={cn('rounded-xl border bg-white', expanded ? 'border-green-300 shadow-sm' : 'border-gray-200')}>
              <div className="flex items-center gap-2 px-3 py-2">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : field.uid)}>
                  {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />}
                  <span className={cn('truncate text-sm', field.type === 'section' ? 'font-semibold text-gray-900' : 'font-medium text-gray-800', !field.label.trim() && 'italic text-gray-400')}>
                    {field.label.trim() || 'Untitled field'}
                  </span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">{FIELD_TYPE_LABELS[field.type]}</span>
                  {field.required && field.type !== 'section' && <span className="shrink-0 text-[11px] text-red-600">Required</span>}
                  {field.staff && <span className="shrink-0 text-[11px] text-sky-700">Staff</span>}
                </button>
                <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Move ${field.label || 'field'} up`} disabled={disabled || index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Move ${field.label || 'field'} down`} disabled={disabled || index === fields.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600 disabled:opacity-30" aria-label={`Remove ${field.label || 'field'}`} disabled={disabled || fields.length <= 1} onClick={() => onChange(fields.filter((item) => item.uid !== field.uid))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {expanded && <FieldEditor field={field} disabled={disabled} onChange={(patch) => onChange(fields.map((item) => (item.uid === field.uid ? { ...item, ...patch } : item)))} />}
            </li>
          )
        })}
      </ol>

      {fields.length < SCHEMA_LIMITS.fields && (
        <div className="flex flex-wrap items-center gap-2">
          <select className={cn(INPUT, 'w-auto')} value={adding} disabled={disabled} aria-label="Field type to add" onChange={(event) => setAdding(event.target.value as FieldType)}>
            {FIELD_TYPES.map((type) => (
              <option key={type} value={type}>{FIELD_TYPE_LABELS[type]}</option>
            ))}
          </select>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:border-green-600 hover:text-green-700 disabled:opacity-40"
            disabled={disabled}
            onClick={() => {
              const field = newBuilderField(adding, fields)
              onChange([...fields, field])
              setOpen(field.uid)
            }}
          >
            <Plus className="h-4 w-4" /> Add field
          </button>
          <span className="text-xs text-gray-400">{fields.length}/{SCHEMA_LIMITS.fields}</span>
        </div>
      )}
    </div>
  )
}
