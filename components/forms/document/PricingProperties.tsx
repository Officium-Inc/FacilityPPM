'use client'

import { Receipt } from 'lucide-react'
import { DEFAULT_TAX, PRICING_LIMITS, PRICING_ROLES, PRICING_ROLE_LABELS, formatCentavos, formatQty, type PricingRole, type PricingRowOptions, type PricingTax } from '@/lib/forms/pricing'
import { SCHEMA_LIMITS } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'

/**
 * Properties of a pricing table in the document form editor (D38), shown while the cursor is in it. The table is
 * edited like any table (type in the cells; the table toolbar adds and deletes rows and columns, merges cells…);
 * here are what makes it a pricing table: the field's settings and tax line, the type of the column the cursor is
 * in, and what the person filling in may do with the row the cursor is in.
 */

export interface PricingContext {
  /** The table's position. */
  pos: number
  settings: { key: string; label: string; required?: boolean; filledBy?: string; help?: string | null; tax?: PricingTax | null }
  /** The row the cursor is in (0: the row naming the columns). */
  row: { index: number; pos: number; options: PricingRowOptions | null; isItem: boolean }
  /** The column the cursor is in and its type (null: plain text). */
  column: { index: number; role: PricingRole | null }
  items: number
  /** Centavos, with the starting quantities. */
  total: number
}

interface Props {
  context: PricingContext
  onSettings: (patch: Partial<PricingContext['settings']>) => void
  onRow: (patch: Partial<PricingRowOptions>) => void
  onRole: (role: PricingRole | null) => void
}

const INPUT = 'w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500'
const LABEL = 'mb-1 block text-xs font-medium text-gray-600'

const ROLE_HINTS: Record<PricingRole | 'text', string> = {
  item: "The item's name; lines under it print as its description.",
  description: 'A description of the item.',
  price: 'A row with a price here is an item (e.g. 1,500.00). Rows without one are headings or notes.',
  qty: 'How many (1 when empty). Mark a row so the tenant can change it.',
  discount: 'A discount in percent (e.g. 10%).',
  amount: 'Counted: unit price × quantity, less the discount. Typed text here is replaced.',
  text: 'Anything else (unit, notes…), printed as written.',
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

function numberOrNull(value: string) {
  return value.trim() === '' || !Number.isFinite(Number(value)) ? null : Math.max(0, Number(value))
}

export default function PricingProperties({ context, onSettings, onRow, onRole }: Props) {
  const { settings, row, column } = context
  const tax = settings.tax ?? null
  const role = column.role ?? 'text'
  const options = row.options

  return (
    <div className="space-y-4">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
          <Receipt className="h-4 w-4 text-green-700" aria-hidden="true" /> Pricing table
        </h3>
        <p className="mt-1 text-xs text-gray-500">
          Type the items and prices in the table. Use the table toolbar to add or delete rows and columns, merge cells or colour them.
        </p>
        <p className="mt-2 rounded-md bg-gray-50 px-2.5 py-1.5 text-sm text-gray-700">
          {context.items} item{context.items === 1 ? '' : 's'} · total <span className="font-semibold">{formatCentavos(context.total)}</span>
          <span className="block text-xs text-gray-400">With the starting quantities.</span>
        </p>
      </div>

      <section className="space-y-2 border-t border-gray-100 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">This column</h4>
        <div>
          <label className={LABEL} htmlFor="pricing-column-role">
            Column type
          </label>
          <select id="pricing-column-role" className={INPUT} value={role} onChange={(event) => onRole(event.target.value === 'text' ? null : (event.target.value as PricingRole))}>
            <option value="text">{PRICING_ROLE_LABELS.text}</option>
            {PRICING_ROLES.map((value) => (
              <option key={value} value={value}>
                {PRICING_ROLE_LABELS[value]}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-gray-400">{ROLE_HINTS[role]} Each type is used by one column.</p>
        </div>
      </section>

      <section className="space-y-2 border-t border-gray-100 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">This row</h4>
        {row.index === 0 ? (
          <p className="text-xs text-gray-500">The first row names the columns and gives their types.</p>
        ) : !row.isItem ? (
          <p className="text-xs text-gray-500">No unit price in this row: it prints as a heading or a note, without an amount.</p>
        ) : (
          <div className="space-y-2">
            <Check label="Optional item" hint="The tenant ticks it to include it" checked={options?.optional === true} onChange={(value) => onRow({ optional: value ? true : undefined, selected: undefined })} />
            {options?.optional && <Check label="Ticked at the start" checked={options.selected === true} onChange={(value) => onRow({ selected: value ? true : undefined })} />}
            <Check label="The tenant can change the quantity" checked={options?.editableQty === true} onChange={(value) => onRow({ editableQty: value ? true : undefined, ...(value ? {} : { minQty: undefined, maxQty: undefined }) })} />
            {options?.editableQty && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL} htmlFor="pricing-row-min">
                    From
                  </label>
                  <input id="pricing-row-min" type="number" min={0} step="any" className={INPUT} placeholder="0" value={options.minQty !== undefined ? formatQty(options.minQty) : ''} onChange={(event) => onRow({ minQty: numberOrNull(event.target.value) ?? undefined })} />
                </div>
                <div>
                  <label className={LABEL} htmlFor="pricing-row-max">
                    To
                  </label>
                  <input id="pricing-row-max" type="number" min={0} step="any" className={INPUT} placeholder="no limit" value={options.maxQty !== undefined ? formatQty(options.maxQty) : ''} onChange={(event) => onRow({ maxQty: numberOrNull(event.target.value) ?? undefined })} />
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="space-y-3 border-t border-gray-100 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Table</h4>
        <div>
          <label className={LABEL} htmlFor="pricing-label">
            Name (shown on errors and reviews)
          </label>
          <input id="pricing-label" className={INPUT} maxLength={SCHEMA_LIMITS.label} value={settings.label ?? ''} onChange={(event) => onSettings({ label: event.target.value })} />
        </div>
        <Check label="Tax line" hint="Added to the subtotal after discounts" checked={Boolean(tax)} onChange={(value) => onSettings({ tax: value ? DEFAULT_TAX : null })} />
        {tax && (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={LABEL} htmlFor="pricing-tax-label">
                Tax name
              </label>
              <input id="pricing-tax-label" className={INPUT} maxLength={PRICING_LIMITS.taxLabel} value={tax.label} onChange={(event) => onSettings({ tax: { ...tax, label: event.target.value } })} />
            </div>
            <div>
              <label className={LABEL} htmlFor="pricing-tax-rate">
                Rate (%)
              </label>
              <input id="pricing-tax-rate" type="number" min={0} max={100} step="any" className={INPUT} value={tax.rate} onChange={(event) => onSettings({ tax: { ...tax, rate: Math.min(100, Math.max(0, Number(event.target.value) || 0)) } })} />
            </div>
          </div>
        )}
        <Check label="Required" hint="At least one item must be chosen" checked={settings.required === true} onChange={(value) => onSettings({ required: value || undefined })} />
        <Check
          label="Filled in by the property management"
          hint="Staff set the quantities and choices when reviewing; tenants see it read-only"
          checked={settings.filledBy === 'staff'}
          onChange={(value) => onSettings({ filledBy: value ? 'staff' : undefined })}
        />
        <div>
          <label className={LABEL} htmlFor="pricing-help">
            Help text (optional)
          </label>
          <input id="pricing-help" className={INPUT} maxLength={SCHEMA_LIMITS.help} value={settings.help ?? ''} onChange={(event) => onSettings({ help: event.target.value || undefined })} />
        </div>
        <p className={cn('text-[11px] text-gray-400')}>
          Key <code className="rounded bg-gray-100 px-1">{settings.key}</code> — answers are stored under it.
        </p>
      </section>
    </div>
  )
}
