'use client'

import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import { PRICING_LIMITS, formatCentavos, formatQty, nextItemId, parsePricing, pricingTotals, type PricingItem, type PricingTax } from '@/lib/forms/pricing'
import { cn } from '@/lib/utils'

/**
 * The items of a pricing table (D38), edited in a dialog: name, description, unit price, quantity, discount (when the
 * table has a discount column), and what the person filling in may do (tick an optional item, change a quantity
 * within limits). The starting totals follow as you type. Saving is one change (one undo step); the server keeps
 * only what lib/forms/pricing.ts allows.
 */

interface Props {
  open: boolean
  items: PricingItem[]
  discount: boolean
  tax: PricingTax | null
  onSave: (items: PricingItem[]) => void
  onClose: () => void
}

/** An item as typed (numbers stay text until saved). */
interface Draft {
  id: string
  name: string
  description: string
  price: string
  qty: string
  discount: string
  optional: boolean
  selected: boolean
  editableQty: boolean
  minQty: string
  maxQty: string
}

const INPUT = 'w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500'
const LABEL = 'mb-0.5 block text-[11px] font-medium text-gray-500'

function toDraft(item: PricingItem): Draft {
  return {
    id: item.id,
    name: item.name,
    description: item.description ?? '',
    price: String(item.price),
    qty: formatQty(item.qty),
    discount: item.discount ? formatQty(item.discount) : '',
    optional: item.optional === true,
    selected: item.selected === true,
    editableQty: item.editableQty === true,
    minQty: item.minQty !== undefined ? formatQty(item.minQty) : '',
    maxQty: item.maxQty !== undefined ? formatQty(item.maxQty) : '',
  }
}

/** The drafts as the whitelist's input (blank numbers are left out, so defaults apply). */
function toInput(drafts: Draft[]) {
  const number = (value: string) => (value.trim() === '' ? undefined : Number(value))
  return drafts.map((draft) => ({
    id: draft.id,
    name: draft.name,
    description: draft.description,
    price: number(draft.price),
    qty: number(draft.qty),
    discount: number(draft.discount),
    optional: draft.optional,
    selected: draft.optional && draft.selected,
    editableQty: draft.editableQty,
    minQty: draft.editableQty ? number(draft.minQty) : undefined,
    maxQty: draft.editableQty ? number(draft.maxQty) : undefined,
  }))
}

export default function PricingItemsDialog({ open, items, discount, tax, onSave, onClose }: Props) {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setDrafts(items.map(toDraft))
    setError(null)
  }, [open, items])

  const parsed = parsePricing({ items: toInput(drafts), discount, tax })
  const totals = 'options' in parsed ? pricingTotals(parsed.options, undefined) : null

  const update = (index: number, patch: Partial<Draft>) => setDrafts((current) => current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)))
  const move = (index: number, step: -1 | 1) =>
    setDrafts((current) => {
      const next = [...current]
      const [draft] = next.splice(index, 1)
      next.splice(index + step, 0, draft)
      return next
    })
  const add = () =>
    setDrafts((current) => [
      ...current,
      { id: nextItemId(current.map((draft) => draft.id)), name: '', description: '', price: '0', qty: '1', discount: '', optional: false, selected: false, editableQty: false, minQty: '', maxQty: '' },
    ])

  function save() {
    const result = parsePricing({ items: toInput(drafts), discount, tax })
    if ('error' in result) {
      setError(result.error)
      return
    }
    onSave(result.options.items)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Pricing table items"
      description="Prices and fixed quantities print as you set them. The person filling in can only tick optional items and change the quantities you allow."
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-gray-600">
            {totals ? (
              <>
                Total with starting quantities: <span className="font-semibold text-gray-900">{formatCentavos(totals.total)}</span>
                {tax && <span className="text-gray-400"> (with {tax.label} {formatQty(tax.rate)}%)</span>}
              </>
            ) : (
              <span className="text-red-600">{error ?? 'Add at least one item.'}</span>
            )}
          </p>
          <div className="flex gap-2">
            <button type="button" className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50" onClick={save} disabled={drafts.length === 0}>
              Save items
            </button>
          </div>
        </div>
      }
    >
      <ol className="space-y-3">
        {drafts.map((draft, index) => (
          <li key={draft.id} className="rounded-lg border border-gray-200 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <span className="mb-2 w-6 shrink-0 text-center text-xs font-medium text-gray-400">{index + 1}</span>
              <div className="min-w-[12rem] flex-[3]">
                <label className={LABEL} htmlFor={`pricing-${draft.id}-name`}>
                  Item
                </label>
                <input id={`pricing-${draft.id}-name`} className={INPUT} maxLength={PRICING_LIMITS.name} value={draft.name} placeholder="Item name" onChange={(event) => update(index, { name: event.target.value })} />
              </div>
              <div className="w-32">
                <label className={LABEL} htmlFor={`pricing-${draft.id}-price`}>
                  Unit price (₱)
                </label>
                <input id={`pricing-${draft.id}-price`} type="number" min={0} step="0.01" inputMode="decimal" className={cn(INPUT, 'text-right')} value={draft.price} onChange={(event) => update(index, { price: event.target.value })} />
              </div>
              <div className="w-24">
                <label className={LABEL} htmlFor={`pricing-${draft.id}-qty`}>
                  {draft.editableQty ? 'Starting qty' : 'Qty'}
                </label>
                <input id={`pricing-${draft.id}-qty`} type="number" min={0} step="any" inputMode="decimal" className={cn(INPUT, 'text-right')} value={draft.qty} onChange={(event) => update(index, { qty: event.target.value })} />
              </div>
              {discount && (
                <div className="w-24">
                  <label className={LABEL} htmlFor={`pricing-${draft.id}-discount`}>
                    Discount %
                  </label>
                  <input id={`pricing-${draft.id}-discount`} type="number" min={0} max={100} step="any" inputMode="decimal" className={cn(INPUT, 'text-right')} value={draft.discount} onChange={(event) => update(index, { discount: event.target.value })} />
                </div>
              )}
              <div className="w-32 pb-2 text-right text-sm font-medium tabular-nums text-gray-800">{totals?.lines.find((line) => line.item.id === draft.id) ? formatCentavos(totals.lines.find((line) => line.item.id === draft.id)!.net) : ''}</div>
              <div className="ml-auto flex shrink-0 gap-0.5 pb-1">
                <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Move item ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30" aria-label={`Move item ${index + 1} down`} disabled={index === drafts.length - 1} onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove item ${index + 1}`} onClick={() => setDrafts((current) => current.filter((_, i) => i !== index))}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="mt-2 pl-8">
              <input className={cn(INPUT, 'text-xs')} maxLength={PRICING_LIMITS.description} value={draft.description} placeholder="Description (optional, printed under the name)" aria-label={`Description of item ${index + 1}`} onChange={(event) => update(index, { description: event.target.value })} />
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-700">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" className="rounded border-gray-300 text-green-600 focus:ring-green-500" checked={draft.optional} onChange={(event) => update(index, { optional: event.target.checked })} />
                  Optional (the tenant ticks it)
                </label>
                {draft.optional && (
                  <label className="flex items-center gap-1.5 text-gray-600">
                    <input type="checkbox" className="rounded border-gray-300 text-green-600 focus:ring-green-500" checked={draft.selected} onChange={(event) => update(index, { selected: event.target.checked })} />
                    Ticked at the start
                  </label>
                )}
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" className="rounded border-gray-300 text-green-600 focus:ring-green-500" checked={draft.editableQty} onChange={(event) => update(index, { editableQty: event.target.checked })} />
                  The tenant can change the quantity
                </label>
                {draft.editableQty && (
                  <span className="flex items-center gap-1.5 text-gray-600">
                    from
                    <input type="number" min={0} step="any" className={cn(INPUT, 'w-20 py-1 text-right')} value={draft.minQty} placeholder="0" aria-label={`Lowest quantity of item ${index + 1}`} onChange={(event) => update(index, { minQty: event.target.value })} />
                    to
                    <input type="number" min={0} step="any" className={cn(INPUT, 'w-24 py-1 text-right')} value={draft.maxQty} placeholder="no limit" aria-label={`Highest quantity of item ${index + 1}`} onChange={(event) => update(index, { maxQty: event.target.value })} />
                  </span>
                )}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {drafts.length < PRICING_LIMITS.items && (
        <button type="button" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm font-medium text-green-700 hover:border-green-400 hover:bg-green-50" onClick={add}>
          <Plus className="h-4 w-4" /> Add item
        </button>
      )}
      {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}
    </Modal>
  )
}
