/**
 * Pricing tables of document forms (D38), like PandaDoc's: items with a unit price and a quantity set in the
 * template by staff, an optional discount per item, a tax line (e.g. VAT 12%) and the totals. The person filling in
 * changes only what the template allows: the quantity of items marked so (within their limits) and whether optional
 * items are included. Prices, names and the other quantities always come from the template version the form is
 * pinned to, never from what the browser sends. Amounts are counted in centavos (integers) and shown in pesos.
 * Pure and client-safe (no imports from the other form modules, which import this one).
 */

export interface PricingItem {
  /** `i1`, `i2` …: answers name the item by it, so it never changes once published. */
  id: string
  name: string
  description?: string
  /** Unit price in pesos (two decimals). */
  price: number
  /** Quantity (two decimals): fixed, or the starting value when the person filling in may change it. */
  qty: number
  /** Discount in percent (only kept when the table has a discount column). */
  discount?: number
  /** The person filling in ticks whether to include it; `selected`: ticked at the start. */
  optional?: true
  selected?: true
  /** The person filling in may change the quantity, from `minQty` (0 by default) to `maxQty`. */
  editableQty?: true
  minQty?: number
  maxQty?: number
}

export interface PricingTax {
  label: string
  /** Percent of the subtotal after discounts. */
  rate: number
}

export interface PricingOptions {
  items: PricingItem[]
  /** A discount column (a percent per item). */
  discount?: true
  /** A tax line added to the subtotal after discounts. */
  tax?: PricingTax
}

/** One answer row per item (strings, like a repeating table's rows). */
export interface PricingRow {
  item: string
  qty: string
  include: 'yes' | 'no'
}

export const PRICING_LIMITS = { items: 50, name: 120, description: 300, price: 100_000_000, qty: 100_000, taxLabel: 20 }
export const DEFAULT_TAX: PricingTax = { label: 'VAT', rate: 12 }
export const ITEM_ID_PATTERN = /^i[0-9]{1,4}$/

/** Two starter items for a new pricing table. */
export const SAMPLE_PRICING: PricingOptions = {
  items: [
    { id: 'i1', name: 'Service fee', description: 'Describe what is included', price: 1000, qty: 1 },
    { id: 'i2', name: 'Additional hours', price: 500, qty: 1, editableQty: true, minQty: 0, maxQty: 24 },
  ],
  tax: DEFAULT_TAX,
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** A number rounded to two decimals within limits, or undefined when it isn't a number. */
function amount(value: unknown, min: number, max: number) {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN
  if (!Number.isFinite(number)) return undefined
  return Math.min(max, Math.max(min, Math.round(number * 100) / 100))
}

/** The next free item id (`i1`, `i2` …). */
export function nextItemId(taken: Iterable<string>) {
  const used = new Set(taken)
  let n = 1
  while (used.has(`i${n}`)) n += 1
  return `i${n}`
}

/** The quantity limits of an item. */
export function qtyLimits(item: Pick<PricingItem, 'minQty' | 'maxQty'>) {
  return { min: item.minQty ?? 0, max: item.maxQty ?? PRICING_LIMITS.qty }
}

/**
 * The whitelist of a pricing table's settings (the template editor's input): items (names, prices, quantities,
 * discounts, optional and quantity rules), the discount column and the tax line. Defaults are left out.
 */
export function parsePricing(attrs: Record<string, unknown>): { options: PricingOptions } | { error: string } {
  const discountColumn = attrs.discount === true
  const raw = Array.isArray(attrs.items) ? attrs.items.filter(isObject) : []
  if (raw.length > PRICING_LIMITS.items) return { error: `A pricing table can have at most ${PRICING_LIMITS.items} items.` }
  const ids = new Set<string>()
  const items: PricingItem[] = []
  for (const entry of raw) {
    let id = typeof entry.id === 'string' && ITEM_ID_PATTERN.test(entry.id) && !ids.has(entry.id) ? entry.id : ''
    if (!id) id = nextItemId([...ids, ...raw.map((other) => String(other.id))])
    ids.add(id)
    const item: PricingItem = {
      id,
      name: text(entry.name, PRICING_LIMITS.name) || 'Item',
      price: amount(entry.price, 0, PRICING_LIMITS.price) ?? 0,
      qty: amount(entry.qty, 0, PRICING_LIMITS.qty) ?? 1,
    }
    const description = text(entry.description, PRICING_LIMITS.description)
    if (description) item.description = description
    const discount = discountColumn ? amount(entry.discount, 0, 100) : undefined
    if (discount) item.discount = discount
    if (entry.optional === true) {
      item.optional = true
      if (entry.selected === true) item.selected = true
    }
    if (entry.editableQty === true) {
      item.editableQty = true
      let min = amount(entry.minQty, 0, PRICING_LIMITS.qty)
      let max = amount(entry.maxQty, 0, PRICING_LIMITS.qty)
      if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min]
      if (min !== undefined && min > 0) item.minQty = min
      if (max !== undefined) item.maxQty = max
      // The starting quantity is one the person filling in could choose
      const limits = qtyLimits(item)
      item.qty = Math.min(limits.max, Math.max(limits.min, item.qty))
    }
    items.push(item)
  }
  if (items.length === 0) return { error: 'Add at least one item.' }
  const options: PricingOptions = { items }
  if (discountColumn) options.discount = true
  if (isObject(attrs.tax)) {
    const rate = amount(attrs.tax.rate, 0, 100)
    options.tax = { label: text(attrs.tax.label, PRICING_LIMITS.taxLabel) || DEFAULT_TAX.label, rate: rate ?? DEFAULT_TAX.rate }
  }
  return { options }
}

/** The answer rows by item id (anything malformed is ignored). */
function answersOf(value: unknown) {
  const answers = new Map<string, { qty?: unknown; include?: unknown }>()
  if (!Array.isArray(value)) return answers
  for (const row of value) if (isObject(row) && typeof row.item === 'string') answers.set(row.item, row)
  return answers
}

function includedOf(item: PricingItem, answer: { include?: unknown } | undefined) {
  if (!item.optional) return true
  if (!answer || answer.include === undefined) return item.selected === true
  return answer.include === 'yes' || answer.include === true
}

/**
 * Cleans an answer for a pricing table: one row per item of the template, with the quantity (kept only for items
 * whose quantity may change, and only within its limits) and whether it is included (only optional items can be
 * left out). Unknown items are dropped; prices are never read from the answer.
 */
export function cleanPricingValue(options: PricingOptions, raw: unknown): { value: Array<Record<string, string>>; error?: string } {
  const answers = answersOf(raw)
  const rows: PricingRow[] = []
  let error: string | undefined
  for (const item of options.items) {
    const answer = answers.get(item.id)
    let qty = item.qty
    if (item.editableQty && answer && answer.qty !== undefined && answer.qty !== null && answer.qty !== '') {
      const number = Number(answer.qty)
      const limits = qtyLimits(item)
      if (!Number.isFinite(number)) error ??= `${item.name}: enter a quantity.`
      else if (number < limits.min || number > limits.max) error ??= `${item.name}: enter a quantity from ${formatQty(limits.min)} to ${formatQty(limits.max)}.`
      else qty = Math.round(number * 100) / 100
    }
    rows.push({ item: item.id, qty: formatQty(qty), include: includedOf(item, answer) ? 'yes' : 'no' })
  }
  return { value: rows as unknown as Array<Record<string, string>>, ...(error ? { error } : {}) }
}

export interface PricingLine {
  item: PricingItem
  qty: number
  included: boolean
  /** Centavos: price × quantity, the discount on it, and what is left. */
  gross: number
  discount: number
  net: number
}

export interface PricingTotals {
  lines: PricingLine[]
  /** Centavos. */
  subtotal: number
  discount: number
  tax: number
  total: number
}

/** The lines and totals of a pricing table for an answer (missing answers use the template's starting values). */
export function pricingTotals(options: PricingOptions, value: unknown): PricingTotals {
  const answers = answersOf(value)
  const lines = options.items.map((item): PricingLine => {
    const answer = answers.get(item.id)
    const included = includedOf(item, answer)
    let qty = item.qty
    if (item.editableQty && answer && answer.qty !== undefined && answer.qty !== '' && answer.qty !== null) {
      const number = Number(answer.qty)
      const limits = qtyLimits(item)
      if (Number.isFinite(number)) qty = Math.min(limits.max, Math.max(limits.min, Math.round(number * 100) / 100))
    }
    const gross = included ? Math.round(Math.round(item.price * 100) * qty) : 0
    const discount = included && options.discount && item.discount ? Math.round((gross * item.discount) / 100) : 0
    return { item, qty, included, gross, discount, net: gross - discount }
  })
  const subtotal = lines.reduce((sum, line) => sum + line.gross, 0)
  const discount = lines.reduce((sum, line) => sum + line.discount, 0)
  const tax = options.tax ? Math.round(((subtotal - discount) * options.tax.rate) / 100) : 0
  return { lines, subtotal, discount, tax, total: subtotal - discount + tax }
}

/** Whether at least one item is included with a quantity above zero (what "required" asks of a pricing table). */
export function pricingChosen(options: PricingOptions, value: unknown) {
  return pricingTotals(options, value).lines.some((line) => line.included && line.qty > 0)
}

/** `123456` → `₱1,234.56` (written out, so the browser and the server print the same). */
export function formatCentavos(value: number) {
  const whole = Math.abs(Math.round(value))
  const pesos = String(Math.floor(whole / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${value < 0 ? '-' : ''}₱${pesos}.${String(whole % 100).padStart(2, '0')}`
}

/** A quantity or percent without trailing zeros: `2`, `1.5`, `0.25`. */
export function formatQty(value: number) {
  return String(Math.round(value * 100) / 100)
}
