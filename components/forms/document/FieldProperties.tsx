'use client'

import { AlignCenter, AlignLeft, AlignRight, ListPlus, Move, Plus, Trash2, Type, X } from 'lucide-react'
import { PREFILL_LABELS, prefillsFor } from '@/lib/forms/builder'
import { FLOATING_KINDS, FLOATING_LABELS, INLINE_FIELD_KINDS, INLINE_FIELD_LABELS, type FloatingKind, type InlineFieldKind } from '@/lib/forms/document'
import { FONT_SIZES } from '@/lib/forms/document-style'
import { DEFAULT_TAX, PRICING_LIMITS, formatCentavos, pricingTotals, type PricingItem, type PricingTax } from '@/lib/forms/pricing'
import { PREFILL_BINDINGS, SCHEMA_LIMITS, type Condition, type PrefillBinding } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'

/**
 * Properties of the selected item of the document form editor (D38): a field's label, kind, requirement, who
 * fills it, prefill and choices (in the text, or placed freely: then also its text size); a merge field's source;
 * an image's width and alignment. Changes apply at once. `onConvert` moves a field between the text and free
 * placement.
 */

export interface SelectedNode {
  name: string
  attrs: Record<string, unknown>
}

export interface ConditionTarget {
  key: string
  label: string
  kind: 'yes_no' | 'select' | 'other'
  options: string[]
}

interface Props {
  selected: SelectedNode
  /** Other fields of the form, for "required only when …". */
  targets: ConditionTarget[]
  onChange: (patch: Record<string, unknown>) => void
  onDelete: () => void
  onClose: () => void
  /** Moves a field between the text and free placement (shown for in-text fields, field blocks and free fields). */
  onConvert?: () => void
  /** Why the field can't be moved into the text (e.g. a signature key too long for a block). */
  convertBlocked?: string
  /** Opens the items of a pricing table. */
  onEditPricing?: () => void
}

const INPUT = 'w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500'
const LABEL = 'mb-1 block text-xs font-medium text-gray-600'

const TITLES: Record<string, string> = {
  field: 'Field',
  longText: 'Long text',
  acknowledgement: 'Acknowledgement',
  signatureBlock: 'Signature',
  repeatingTable: 'Repeating table',
  pricingTable: 'Pricing table',
  token: 'Merge field',
  controlNo: 'Control number',
  image: 'Image',
  floating: 'Free field',
}

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm text-gray-700">
      <input type="checkbox" className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        {hint && <span className="block text-xs text-gray-400">{hint}</span>}
      </span>
    </label>
  )
}

function text(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function conditionKind(condition: unknown): 'none' | 'filled' | 'yes' | 'equals' {
  if (!condition || typeof condition !== 'object') return 'none'
  if ('filled' in condition) return 'filled'
  if ('anyYes' in condition) return 'yes'
  if ('equals' in condition) return 'equals'
  return 'none'
}

function ConditionEditor({ value, targets, onChange }: { value: unknown; targets: ConditionTarget[]; onChange: (condition: Condition | null) => void }) {
  const kind = conditionKind(value)
  const condition = (value ?? {}) as Partial<{ filled: string; anyYes: string[]; equals: { key: string; value: string | boolean } }>
  const key = kind === 'filled' ? condition.filled : kind === 'yes' ? condition.anyYes?.[0] : kind === 'equals' ? condition.equals?.key : ''
  const yesNo = targets.filter((target) => target.kind === 'yes_no')
  const choices = targets.filter((target) => target.kind === 'select')
  const choiceTarget = choices.find((target) => target.key === key)
  return (
    <div className="space-y-2 rounded-md border border-gray-200 p-2">
      <label className={LABEL}>Required only when…</label>
      <select
        className={INPUT}
        value={kind}
        onChange={(event) => {
          const next = event.target.value
          if (next === 'none') onChange(null)
          else if (next === 'filled' && targets[0]) onChange({ filled: targets[0].key })
          else if (next === 'yes' && yesNo[0]) onChange({ anyYes: [yesNo[0].key] })
          else if (next === 'equals' && choices[0]) onChange({ equals: { key: choices[0].key, value: 'o1' } })
        }}
      >
        <option value="none">No condition</option>
        {targets.length > 0 && <option value="filled">Another field is answered</option>}
        {yesNo.length > 0 && <option value="yes">A Yes / No is answered Yes</option>}
        {choices.length > 0 && <option value="equals">A choice is picked</option>}
      </select>
      {kind !== 'none' && (
        <select
          className={INPUT}
          value={key ?? ''}
          aria-label="Field"
          onChange={(event) => {
            const target = event.target.value
            if (kind === 'filled') onChange({ filled: target })
            else if (kind === 'yes') onChange({ anyYes: [target] })
            else onChange({ equals: { key: target, value: 'o1' } })
          }}
        >
          {(kind === 'yes' ? yesNo : kind === 'equals' ? choices : targets).map((target) => (
            <option key={target.key} value={target.key}>
              {target.label}
            </option>
          ))}
        </select>
      )}
      {kind === 'equals' && choiceTarget && (
        <select
          className={INPUT}
          value={String(condition.equals?.value ?? 'o1')}
          aria-label="Choice"
          onChange={(event) => onChange({ equals: { key: choiceTarget.key, value: event.target.value } })}
        >
          {choiceTarget.options.map((option, index) => (
            <option key={index} value={`o${index + 1}`}>
              {option}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

/**
 * A signature as a block (a line with the printed name and date, in the text) or as a field (a box placed freely,
 * like PandaDoc's); switching keeps its label, key and settings.
 */
function SignatureSwitch({ floating, onConvert, blocked }: { floating: boolean; onConvert: () => void; blocked?: string }) {
  const options = [
    { id: 'block', label: 'Signature block', active: !floating, disabled: Boolean(blocked) },
    { id: 'field', label: 'Signature field', active: floating, disabled: false },
  ]
  return (
    <div>
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Signature style">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.active}
            disabled={option.disabled && !option.active}
            onClick={() => {
              if (!option.active) onConvert()
            }}
            className={cn('rounded-md px-2 py-1.5 text-xs font-medium disabled:opacity-40', option.active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900')}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-gray-400">
        {floating
          ? blocked ?? 'A box placed anywhere on the page. Its printed name and date are free fields too.'
          : 'A signature line in the text, with the printed name and date under it.'}
      </p>
    </div>
  )
}

/** A pricing table's settings: its items (in a dialog), the discount column and the tax line. */
function PricingSettings({ attrs, onChange, onEditPricing }: { attrs: Record<string, unknown>; onChange: Props['onChange']; onEditPricing?: () => void }) {
  const items = Array.isArray(attrs.items) ? (attrs.items as PricingItem[]) : []
  const tax = attrs.tax && typeof attrs.tax === 'object' ? (attrs.tax as PricingTax) : null
  const totals = pricingTotals({ items, ...(attrs.discount === true ? { discount: true } : {}), ...(tax ? { tax } : {}) }, undefined)
  return (
    <div className="space-y-3">
      <div className="rounded-md border border-gray-200 p-2.5">
        <p className="text-sm text-gray-700">
          {items.length} item{items.length === 1 ? '' : 's'} · total <span className="font-semibold">{formatCentavos(totals.total)}</span>
        </p>
        <p className="text-xs text-gray-400">With the starting quantities{items.some((item) => item.optional) ? ' and optional items as ticked at the start' : ''}.</p>
        {onEditPricing && (
          <button type="button" className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-green-400 hover:bg-green-50 hover:text-green-800" onClick={onEditPricing}>
            <ListPlus className="h-4 w-4" aria-hidden="true" /> Edit items…
          </button>
        )}
      </div>
      <Check label="Discount column" hint="A discount in percent per item" checked={attrs.discount === true} onChange={(value) => onChange({ discount: value ? true : null })} />
      <Check label="Tax line" hint="Added to the subtotal after discounts" checked={Boolean(tax)} onChange={(value) => onChange({ tax: value ? DEFAULT_TAX : null })} />
      {tax && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={LABEL}>Tax name</label>
            <input className={INPUT} maxLength={PRICING_LIMITS.taxLabel} value={tax.label} onChange={(event) => onChange({ tax: { ...tax, label: event.target.value } })} />
          </div>
          <div>
            <label className={LABEL}>Rate (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              className={INPUT}
              value={tax.rate}
              onChange={(event) => onChange({ tax: { ...tax, rate: Math.min(100, Math.max(0, Number(event.target.value) || 0)) } })}
            />
          </div>
        </div>
      )}
    </div>
  )
}

export default function FieldProperties({ selected, targets, onChange, onDelete, onClose, onConvert, convertBlocked, onEditPricing }: Props) {
  const { name, attrs } = selected
  const keyed = typeof attrs.key === 'string' && attrs.key
  const isFloating = name === 'floating'
  const floatingKind = (FLOATING_KINDS as readonly string[]).includes(String(attrs.kind)) ? (attrs.kind as FloatingKind) : 'text'
  // Free fields of an in-text kind have the same settings as a field in the text
  const isField = name === 'field' || (isFloating && (INLINE_FIELD_KINDS as readonly string[]).includes(floatingKind))
  const kind = (INLINE_FIELD_KINDS as readonly string[]).includes(String(attrs.kind)) ? (attrs.kind as InlineFieldKind) : 'text'
  const textLike = name === 'longText' || (isFloating && floatingKind === 'longText')
  const prefills = isField
    ? kind === 'select' || kind === 'yes_no' || kind === 'time' || kind === 'datetime'
      ? []
      : prefillsFor(kind === 'date' ? 'date' : kind === 'text' ? 'text' : 'number')
    : textLike
      ? prefillsFor('textarea')
      : []
  const staff = attrs.filledBy === 'staff'
  const columns = Array.isArray(attrs.columns) ? (attrs.columns as Array<{ label: string; type: 'text' | 'number'; required?: boolean }>) : []
  const otherTargets = targets.filter((target) => target.key !== attrs.key)
  const signature = name === 'signatureBlock' || (isFloating && floatingKind === 'signature')

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-900">{signature ? 'Signature' : TITLES[name] ?? 'Selection'}</h3>
        <button type="button" className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Close properties" onClick={onClose}>
          <X className="h-4 w-4" />
        </button>
      </div>

      {signature && onConvert && <SignatureSwitch floating={isFloating} onConvert={onConvert} blocked={convertBlocked} />}

      {name === 'token' && (
        <div>
          <label className={LABEL}>Filled in with</label>
          <select className={INPUT} value={text(attrs.binding)} onChange={(event) => onChange({ binding: event.target.value })}>
            {PREFILL_BINDINGS.map((binding) => (
              <option key={binding} value={binding}>
                {PREFILL_LABELS[binding]}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-gray-500">Printed from the company profile, the person filling in or the work order.</p>
        </div>
      )}

      {name === 'controlNo' && <p className="text-xs text-gray-500">Shows the form&apos;s control number, given when it is first submitted.</p>}

      {name === 'image' && (
        <>
          <div>
            <label className={LABEL}>Position</label>
            <div className="flex gap-1">
              {(
                [
                  [null, 'Left', AlignLeft, 'left'],
                  [null, 'Centre', AlignCenter, 'center'],
                  [null, 'Right', AlignRight, 'right'],
                ] as const
              ).map(([, label, Icon, value]) => {
                const current = (attrs.align === 'left' || attrs.align === 'right' ? attrs.align : 'center') === value
                return (
                  <button
                    key={value}
                    type="button"
                    className={cn('flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-xs', current ? 'border-green-600 bg-green-50 text-green-800' : 'border-gray-200 text-gray-700 hover:bg-gray-50')}
                    aria-pressed={current}
                    onClick={() => onChange({ align: value === 'center' ? null : value })}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
                  </button>
                )
              })}
            </div>
            <p className="mt-1 text-xs text-gray-400">Drag a corner of the image to resize it.</p>
          </div>
          <div>
            <label className={LABEL}>Width: {Number(attrs.width) || 100}% of the line</label>
            <input type="range" min={10} max={100} step={5} className="w-full accent-green-600" value={Number(attrs.width) || 100} onChange={(event) => onChange({ width: Number(event.target.value) === 100 ? null : Number(event.target.value) })} />
          </div>
          <div>
            <label className={LABEL}>Description (for screen readers)</label>
            <input className={INPUT} maxLength={200} value={text(attrs.alt)} onChange={(event) => onChange({ alt: event.target.value })} />
          </div>
        </>
      )}

      {keyed && (
        <>
          <div>
            <label className={LABEL}>{name === 'acknowledgement' ? 'Name (shown on errors and reviews)' : 'Label'}</label>
            <input className={INPUT} maxLength={SCHEMA_LIMITS.label} value={text(attrs.label)} onChange={(event) => onChange({ label: event.target.value })} />
          </div>

          {isFloating && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={LABEL}>Kind</label>
                <select
                  className={INPUT}
                  value={floatingKind}
                  onChange={(event) => {
                    const next = event.target.value as FloatingKind
                    onChange({ kind: next, prefill: null, format: null, ...(next === 'select' && !Array.isArray(attrs.options) ? { options: ['Option 1', 'Option 2'] } : {}) })
                  }}
                >
                  {FLOATING_KINDS.map((option) => (
                    <option key={option} value={option}>
                      {FLOATING_LABELS[option]}
                    </option>
                  ))}
                </select>
              </div>
              {floatingKind !== 'checkbox' && floatingKind !== 'signature' && (
                <div>
                  <label className={LABEL}>Text size (pt)</label>
                  <select className={INPUT} value={typeof attrs.fontSize === 'number' ? attrs.fontSize : ''} onChange={(event) => onChange({ fontSize: event.target.value === '' ? null : Number(event.target.value) })}>
                    <option value="">Same as the text</option>
                    {FONT_SIZES.filter((size) => size <= 24).map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {isFloating && floatingKind === 'checkbox' && (
            <div>
              <label className={LABEL}>Statement (shown on reviews and the phone view)</label>
              <textarea className={cn(INPUT, 'resize-y')} rows={3} maxLength={SCHEMA_LIMITS.statement} value={text(attrs.statement)} placeholder={text(attrs.label)} onChange={(event) => onChange({ statement: event.target.value || null })} />
            </div>
          )}

          {isField && !isFloating && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={LABEL}>Kind</label>
                <select
                  className={INPUT}
                  value={kind}
                  onChange={(event) => {
                    const next = event.target.value as InlineFieldKind
                    onChange({ kind: next, prefill: null, format: null, ...(next === 'select' && !Array.isArray(attrs.options) ? { options: ['Option 1', 'Option 2'] } : {}) })
                  }}
                >
                  {INLINE_FIELD_KINDS.map((option) => (
                    <option key={option} value={option}>
                      {INLINE_FIELD_LABELS[option]}
                    </option>
                  ))}
                </select>
              </div>
              {(kind === 'text' || kind === 'number' || kind === 'select') && (
                <div>
                  <label className={LABEL}>Width</label>
                  <select className={INPUT} value={text(attrs.size) || 'medium'} onChange={(event) => onChange({ size: event.target.value })}>
                    <option value="short">Short</option>
                    <option value="medium">Medium</option>
                    <option value="long">Long</option>
                  </select>
                </div>
              )}
            </div>
          )}

          {isField && kind === 'text' && (
            <div>
              <label className={LABEL}>Format</label>
              <select className={INPUT} value={text(attrs.format)} onChange={(event) => onChange({ format: event.target.value || null })}>
                <option value="">Any text</option>
                <option value="email">Email address</option>
                <option value="phone">Phone number</option>
              </select>
            </div>
          )}

          {isField && kind === 'number' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={LABEL}>Lowest</label>
                <input type="number" className={INPUT} value={typeof attrs.min === 'number' ? attrs.min : ''} onChange={(event) => onChange({ min: event.target.value === '' ? null : Number(event.target.value) })} />
              </div>
              <div>
                <label className={LABEL}>Highest</label>
                <input type="number" className={INPUT} value={typeof attrs.max === 'number' ? attrs.max : ''} onChange={(event) => onChange({ max: event.target.value === '' ? null : Number(event.target.value) })} />
              </div>
              <div className="col-span-2">
                <Check label="Whole numbers only" checked={attrs.integer === true} onChange={(value) => onChange({ integer: value })} />
              </div>
            </div>
          )}

          {isField && kind === 'select' && (
            <div>
              <label className={LABEL}>Choices (one per line)</label>
              <textarea
                className={cn(INPUT, 'resize-y')}
                rows={Math.min(8, Math.max(3, (Array.isArray(attrs.options) ? attrs.options.length : 2) + 1))}
                value={Array.isArray(attrs.options) ? (attrs.options as string[]).join('\n') : ''}
                onChange={(event) => onChange({ options: event.target.value.split('\n').slice(0, SCHEMA_LIMITS.options) })}
                onBlur={(event) => onChange({ options: event.target.value.split('\n').map((option) => option.trim()).filter(Boolean) })}
              />
            </div>
          )}

          {name === 'longText' && (
            <div>
              <label className={LABEL}>Lines on the PDF</label>
              <input type="number" min={2} max={12} className={INPUT} value={Number(attrs.lines) || 3} onChange={(event) => onChange({ lines: Math.min(12, Math.max(2, Number(event.target.value) || 3)) })} />
            </div>
          )}

          {name === 'acknowledgement' && (
            <div>
              <label className={LABEL}>Statement</label>
              <textarea className={cn(INPUT, 'resize-y')} rows={4} maxLength={SCHEMA_LIMITS.statement} value={text(attrs.statement)} onChange={(event) => onChange({ statement: event.target.value })} />
            </div>
          )}

          {name === 'signatureBlock' && (
            <div className="space-y-2">
              <Check label="Printed name under the signature" checked={attrs.withName !== false} onChange={(value) => onChange({ withName: value })} />
              <Check label="Date next to the signature" checked={attrs.withDate === true} onChange={(value) => onChange({ withDate: value })} />
              <div>
                <label className={LABEL}>Caption (optional)</label>
                <input className={INPUT} maxLength={120} placeholder="Signature over Printed Name" value={text(attrs.caption)} onChange={(event) => onChange({ caption: event.target.value || null })} />
              </div>
            </div>
          )}

          {name === 'repeatingTable' && (
            <div className="space-y-2">
              <label className={LABEL}>Columns</label>
              {columns.map((column, index) => {
                const update = (patch: Partial<(typeof columns)[number]>) => onChange({ columns: columns.map((item, i) => (i === index ? { ...item, ...patch } : item)) })
                return (
                  <div key={index} className="flex items-center gap-1">
                    <input className={cn(INPUT, 'flex-1')} maxLength={80} value={column.label} aria-label={`Column ${index + 1}`} onChange={(event) => update({ label: event.target.value })} />
                    <select className={cn(INPUT, 'w-24')} value={column.type} aria-label={`Column ${index + 1} type`} onChange={(event) => update({ type: event.target.value as 'text' | 'number' })}>
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                    </select>
                    <label className="flex items-center gap-1 text-xs text-gray-600" title="Required">
                      <input type="checkbox" className="rounded border-gray-300 text-green-600" checked={column.required === true} onChange={(event) => update({ required: event.target.checked })} /> Req.
                    </label>
                    <button type="button" className="rounded p-1 text-gray-400 hover:text-red-600 disabled:opacity-30" aria-label={`Remove column ${index + 1}`} disabled={columns.length <= 1} onClick={() => onChange({ columns: columns.filter((_, i) => i !== index) })}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )
              })}
              {columns.length < SCHEMA_LIMITS.columns && (
                <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-green-700 hover:underline" onClick={() => onChange({ columns: [...columns, { label: `Column ${columns.length + 1}`, type: 'text' }] })}>
                  <Plus className="h-3.5 w-3.5" /> Add column
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL}>Most rows</label>
                  <input type="number" min={1} max={SCHEMA_LIMITS.rows} className={INPUT} value={Number(attrs.maxRows) || 10} onChange={(event) => onChange({ maxRows: Math.min(SCHEMA_LIMITS.rows, Math.max(1, Number(event.target.value) || 1)) })} />
                </div>
                <div>
                  <label className={LABEL}>Rows on the PDF</label>
                  <input type="number" min={1} max={SCHEMA_LIMITS.rows} className={INPUT} value={Number(attrs.pdfRows) || 5} onChange={(event) => onChange({ pdfRows: Math.min(SCHEMA_LIMITS.rows, Math.max(1, Number(event.target.value) || 1)) })} />
                </div>
              </div>
            </div>
          )}

          {name === 'pricingTable' && <PricingSettings attrs={attrs} onChange={onChange} onEditPricing={onEditPricing} />}

          {prefills.length > 0 && !staff && (
            <div>
              <label className={LABEL}>Fill in automatically</label>
              <select className={INPUT} value={text(attrs.prefill)} onChange={(event) => onChange({ prefill: event.target.value || null })}>
                <option value="">No</option>
                {prefills.map((binding) => (
                  <option key={binding} value={binding}>
                    {PREFILL_LABELS[binding as PrefillBinding]}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2 border-t border-gray-100 pt-3">
            <Check label="Required" checked={attrs.required === true} onChange={(value) => onChange({ required: value, ...(value ? { requiredIf: null } : {}) })} />
            <Check
              label="Filled in by the property management"
              hint="When reviewing (e.g. Approved by); tenants see it read-only"
              checked={staff}
              onChange={(value) => onChange({ filledBy: value ? 'staff' : 'tenant', ...(value ? { prefill: null } : {}) })}
            />
          </div>

          {attrs.required !== true && otherTargets.length > 0 && <ConditionEditor value={attrs.requiredIf} targets={otherTargets} onChange={(condition) => onChange({ requiredIf: condition })} />}

          <div>
            <label className={LABEL}>Help text (optional)</label>
            <input className={INPUT} maxLength={SCHEMA_LIMITS.help} value={text(attrs.help)} onChange={(event) => onChange({ help: event.target.value || null })} />
          </div>

          <p className="text-[11px] text-gray-400">
            Key <code className="rounded bg-gray-100 px-1">{String(attrs.key)}</code> — answers are stored under it.
          </p>
        </>
      )}

      {onConvert && !signature && (
        <button
          type="button"
          className="flex w-full items-center justify-center gap-1.5 rounded-md border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:border-green-400 hover:bg-green-50 hover:text-green-800 disabled:opacity-40"
          onClick={onConvert}
          disabled={Boolean(convertBlocked)}
          title={
            convertBlocked ??
            (isFloating
              ? 'Put the field back into the text, at the end of its paragraph (a checkbox or long text becomes a block)'
              : name === 'field'
                ? 'Lift the field off its line and place it freely where it is'
                : 'Place the field freely where the block is; its text stays on the page')
          }
        >
          {isFloating ? <Type className="h-4 w-4" aria-hidden="true" /> : <Move className="h-4 w-4" aria-hidden="true" />}
          {isFloating ? 'Put in the text' : 'Place freely on the page'}
        </button>
      )}

      <button type="button" className="inline-flex items-center gap-1.5 text-sm font-medium text-red-600 hover:text-red-700" onClick={onDelete}>
        <Trash2 className="h-4 w-4" /> Remove {TITLES[name]?.toLowerCase() ?? 'item'}
      </button>
    </div>
  )
}
