import {
  KEY_PATTERN,
  PREFILL_BINDINGS,
  SCHEMA_LIMITS,
  parseFormSchema,
  type Condition,
  type FormField,
  type FormSchema,
  type PrefillBinding,
} from './schema'
import { PREFILL_LABELS } from './builder'
import {
  ITEM_ID_PATTERN,
  PRICING_LIMITS,
  formatCentavos,
  formatQty,
  isPricingRole,
  nextItemId,
  parsePricing,
  parseRowOptions,
  parseTax,
  pricingItemOf,
  type PricingItem,
  type PricingOptions,
  type PricingRole,
  type PricingRowOptions,
  type PricingRowText,
  type PricingTax,
} from './pricing'
import {
  DEFAULT_LAYOUT,
  FLOATING_LIMITS,
  FLOATING_MIN,
  FLOATING_SIZES,
  FONT_SIZE_LIMITS,
  HEADER_TEXT_MAX,
  INDENT_MAX,
  LINE_HEIGHT_LIMITS,
  MARGIN_LIMITS,
  SPACING_MAX,
  TABLE_SIZE,
  normalizeColor,
  normalizeFontFamily,
  parseFontSize,
  type DocumentLayout,
  type FontFamily,
  type HeaderFooter,
} from './document-style'

/**
 * Document forms (D38): a custom form written as a document — headings, text, lists, tables, images, notices —
 * with fillable fields placed in the text and in tables, signature blocks and repeating tables. The document is a
 * strict whitelist of the Tiptap (ProseMirror) JSON the template editor produces; the server keeps only these
 * nodes and attributes, so it renders without HTML on screen and in the PDF. The form's fields (what is
 * validated, prefilled and stored) are extracted from it, so the rest of the forms engine works unchanged.
 * Pure and client-safe.
 */

// ── Types ───────────────────────────────────────────────────────────────────

export type DocMarkType = 'bold' | 'italic' | 'underline' | 'strike' | 'superscript' | 'subscript'
export type DocAlign = 'left' | 'center' | 'right' | 'justify'

/** Text style: a catalog font, a size (`'14pt'`) and a colour (`#rrggbb`). */
export interface DocTextStyle {
  fontFamily?: FontFamily
  fontSize?: string
  color?: string
}

export type DocMark = { type: DocMarkType } | { type: 'highlight'; attrs?: { color: string } } | { type: 'textStyle'; attrs: DocTextStyle }

export interface DocText {
  type: 'text'
  text: string
  marks?: DocMark[]
}

/** The id of a top-level block (free fields are pinned to it). */
export interface DocBlockId {
  id?: string
}

/** Paragraph formatting: alignment, line spacing, space before/after (pt) and indent steps. */
export interface DocBlockFormat {
  textAlign?: DocAlign
  lineHeight?: number
  spaceBefore?: number
  spaceAfter?: number
  indent?: number
}

export interface DocHardBreak {
  type: 'hardBreak'
}

/** Kinds of fields that sit inside a line of text (or a table cell). */
export const INLINE_FIELD_KINDS = ['text', 'number', 'date', 'time', 'datetime', 'select', 'yes_no'] as const
export type InlineFieldKind = (typeof INLINE_FIELD_KINDS)[number]

export type FieldSize = 'short' | 'medium' | 'long'

interface FieldCommon {
  key: string
  label: string
  help?: string
  required?: boolean
  requiredIf?: Condition
  filledBy?: 'tenant' | 'staff'
}

export interface InlineFieldAttrs extends FieldCommon {
  kind: InlineFieldKind
  size?: FieldSize
  prefill?: PrefillBinding
  format?: 'email' | 'phone'
  /** Choice labels (kind select); stored values are o1, o2 … in this order. */
  options?: string[]
  min?: number
  max?: number
  integer?: boolean
}

export interface DocField {
  type: 'field'
  attrs: InlineFieldAttrs
}

/** A value of the company, the member or the work order printed as text (prefilled, not typed). */
export interface DocToken {
  type: 'token'
  attrs: { binding: PrefillBinding }
}

/** The form's control number (given at first submission). */
export interface DocControlNo {
  type: 'controlNo'
}

export type DocInline = DocText | DocHardBreak | DocField | DocToken | DocControlNo

export interface DocParagraph {
  type: 'paragraph'
  attrs?: DocBlockFormat & DocBlockId
  content?: DocInline[]
}

export interface DocHeading {
  type: 'heading'
  attrs: DocBlockFormat & DocBlockId & { level: 1 | 2 | 3 }
  content?: DocInline[]
}

export interface DocListItem {
  type: 'listItem'
  content: Array<DocParagraph | DocList>
}

export interface DocList {
  type: 'bulletList' | 'orderedList'
  attrs?: DocBlockId & { start?: number }
  content: DocListItem[]
}

export interface DocTableCell {
  type: 'tableCell' | 'tableHeader'
  /** `background`: `#rrggbb`; `role`: the column type of a pricing table (on its first row's cells only). */
  attrs?: { colspan?: number; rowspan?: number; colwidth?: number[]; background?: string; role?: PricingRole }
  content: Array<DocParagraph | DocList>
}

export interface DocTableRow {
  type: 'tableRow'
  /** `height`: the row's least height in pt (taller when its text needs it); `item`: a pricing table row's options. */
  attrs?: { height?: number; item?: PricingRowOptions }
  content: DocTableCell[]
}

/** A pricing table's settings: the field it is (key, label, who fills it…) and its tax line. */
export interface DocPricing extends FieldCommon {
  tax?: PricingTax
}

export interface DocTable {
  type: 'table'
  /**
   * `borders: 'none'` hides the grid (all borders is the default); `width`: percent of the line (100, the default,
   * is left out); `align`: where a narrower table sits (left is the default); `pricing`: the table is a pricing
   * table (lib/forms/pricing.ts): its first row names the columns and gives their types, the rows below are items.
   */
  attrs?: DocBlockId & { borders?: 'none'; width?: number; align?: 'center' | 'right'; pricing?: DocPricing }
  content: DocTableRow[]
}

export interface DocImage {
  type: 'image'
  /** `width`: percent of the line (10–100); `align`: left or right (centre is the default). */
  attrs: DocBlockId & { src: string; alt?: string; width?: number; align?: 'left' | 'right' }
}

export interface DocLongText {
  type: 'longText'
  attrs: FieldCommon & DocBlockId & { lines?: number; prefill?: PrefillBinding }
}

export interface DocAcknowledgement {
  type: 'acknowledgement'
  attrs: FieldCommon & DocBlockId & { statement: string }
}

export interface DocSignatureBlock {
  type: 'signatureBlock'
  /** Fields: `key` (signature), `key_name` (printed name) and `key_date` when asked for. */
  attrs: FieldCommon & DocBlockId & { withName: boolean; withDate: boolean; caption?: string }
}

export interface DocRepeatingTable {
  type: 'repeatingTable'
  attrs: FieldCommon &
    DocBlockId & {
      columns: Array<{ label: string; type: 'text' | 'number'; required?: boolean }>
      maxRows: number
      /** Rows printed on the PDF (empty rows are lines to fill by hand). */
      pdfRows: number
    }
}

export interface DocNotice {
  type: 'notice'
  attrs?: DocBlockId
  content: DocTextBlock[]
}

export interface DocColumn {
  type: 'column'
  content: DocFlowBlock[]
}

export interface DocColumns {
  type: 'columns'
  attrs?: DocBlockId
  content: [DocColumn, DocColumn]
}

export interface DocHorizontalRule {
  type: 'horizontalRule'
  attrs?: DocBlockId
}

export interface DocPageBreak {
  type: 'pageBreak'
  attrs?: DocBlockId
}

// ── Free (floating) fields ──────────────────────────────────────────────────

/** Kinds of fields that can be placed freely on the page. */
export const FLOATING_KINDS = [...INLINE_FIELD_KINDS, 'checkbox', 'signature', 'longText'] as const
export type FloatingKind = (typeof FLOATING_KINDS)[number]

export interface FloatingAttrs extends FieldCommon {
  prefill?: PrefillBinding
  format?: 'email' | 'phone'
  options?: string[]
  min?: number
  max?: number
  integer?: boolean
  /** Text size in the box (pt); the layout's size when absent. */
  fontSize?: number
  /** A checkbox's statement (shown on reviews and in the list view). */
  statement?: string
}

/**
 * A field placed freely on the page: a box of `w` × `h` pt whose top-left corner is `x`, `y` pt from the top-left of
 * its anchor block (in the content box, so margins don't count).
 */
export interface FloatingField {
  anchor: string
  x: number
  y: number
  w: number
  h: number
  kind: FloatingKind
  attrs: FloatingAttrs
}

/** Text blocks (allowed in notices). */
export type DocTextBlock = DocParagraph | DocHeading | DocList
/** Blocks allowed in a column (anything but columns and page breaks). */
export type DocFlowBlock =
  | DocTextBlock
  | DocTable
  | DocImage
  | DocLongText
  | DocAcknowledgement
  | DocSignatureBlock
  | DocRepeatingTable
  | DocNotice
  | DocHorizontalRule
export type DocBlock = DocFlowBlock | DocColumns | DocPageBreak

export interface FormDocument {
  type: 'doc'
  /**
   * `layout`: page layout (margins, default font, header/footer); without it the document uses LEGACY_LAYOUT.
   * `floating`: free-placed fields, pinned to top-level blocks by their `id`.
   */
  attrs?: { layout?: DocumentLayout; floating?: FloatingField[] }
  content: DocBlock[]
}

export const DOCUMENT_LIMITS = {
  depth: 12,
  nodes: 6000,
  characters: 60000,
  images: 10,
  fields: 150,
  tableRows: 60,
  tableColumns: 12,
  colspan: 12,
}

export const INLINE_FIELD_LABELS: Record<InlineFieldKind, string> = {
  text: 'Short text',
  number: 'Number',
  date: 'Date',
  time: 'Time',
  datetime: 'Date and time',
  select: 'Choice',
  yes_no: 'Yes / No',
}

export const FLOATING_LABELS: Record<FloatingKind, string> = { ...INLINE_FIELD_LABELS, checkbox: 'Checkbox', signature: 'Signature', longText: 'Long text' }

// ── Keys ────────────────────────────────────────────────────────────────────

/** The field of a merge token: `company.name` → `t_company_name`. */
export function tokenKey(binding: PrefillBinding) {
  return `t_${binding.replace(/\./g, '_')}`
}

export const SIGNATURE_KEY_MAX = 34

export function signatureKeys(key: string) {
  return { signature: key, name: `${key}_name`, date: `${key}_date` }
}

// ── Parsing ─────────────────────────────────────────────────────────────────

class DocumentError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

const PREFILLS = new Set<string>(PREFILL_BINDINGS)
const ALIGNS = new Set<string>(['left', 'center', 'right', 'justify'])

function prefillOf(value: unknown): PrefillBinding | undefined {
  return typeof value === 'string' && PREFILLS.has(value) ? (value as PrefillBinding) : undefined
}

function conditionOf(value: unknown): Condition | undefined {
  if (!isObject(value)) return undefined
  if (Array.isArray(value.anyYes)) {
    const keys = value.anyYes.filter((key): key is string => typeof key === 'string' && KEY_PATTERN.test(key)).slice(0, 20)
    return keys.length ? { anyYes: keys } : undefined
  }
  if (isObject(value.equals) && typeof value.equals.key === 'string' && KEY_PATTERN.test(value.equals.key)) {
    const target = value.equals.value
    if (typeof target === 'string' || typeof target === 'boolean') return { equals: { key: value.equals.key, value: typeof target === 'string' ? target.slice(0, 200) : target } }
  }
  if (typeof value.filled === 'string' && KEY_PATTERN.test(value.filled)) return { filled: value.filled }
  return undefined
}

/** Block ids: `b` and up to 10 lower-case letters or digits. */
export const BLOCK_ID_PATTERN = /^b[a-z0-9]{1,10}$/

/** A finite number clamped to [min, max] and rounded to `step`, or undefined. */
function numberIn(value: unknown, min: number, max: number, step = 0.5): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  // toFixed: 23 × 0.05 is 1.1500000000000001 in floating point
  return Math.min(max, Math.max(min, Number((Math.round(value / step) * step).toFixed(4))))
}

/** Marks in one order, whatever order the editor or a paste gave them. */
const MARK_ORDER = ['textStyle', 'highlight', 'bold', 'italic', 'underline', 'strike', 'superscript', 'subscript']

/** Paragraph formatting kept on paragraphs and headings (defaults left out). */
function blockFormatOf(attrs: unknown): DocBlockFormat {
  if (!isObject(attrs)) return {}
  const format: DocBlockFormat = {}
  if (typeof attrs.textAlign === 'string' && ALIGNS.has(attrs.textAlign) && attrs.textAlign !== 'left') format.textAlign = attrs.textAlign as DocAlign
  const lineHeight = numberIn(attrs.lineHeight, LINE_HEIGHT_LIMITS.min, LINE_HEIGHT_LIMITS.max, 0.05)
  if (lineHeight !== undefined) format.lineHeight = lineHeight
  const before = numberIn(attrs.spaceBefore, 0, SPACING_MAX)
  if (before !== undefined) format.spaceBefore = before
  const after = numberIn(attrs.spaceAfter, 0, SPACING_MAX)
  if (after !== undefined) format.spaceAfter = after
  const indent = numberIn(attrs.indent, 0, INDENT_MAX, 1)
  if (indent) format.indent = indent
  return format
}

function headerFooterOf(value: unknown): HeaderFooter | undefined {
  if (!isObject(value)) return undefined
  const line: HeaderFooter = {}
  for (const side of ['left', 'center', 'right'] as const) {
    const part = text(value[side], HEADER_TEXT_MAX)
    if (part) line[side] = part
  }
  return Object.keys(line).length ? line : undefined
}

/** A document's page layout, kept in full when given (missing values take the defaults), or undefined. */
export function parseDocumentLayout(value: unknown): DocumentLayout | undefined {
  if (!isObject(value)) return undefined
  const margins = isObject(value.margins) ? value.margins : {}
  const margin = (side: keyof DocumentLayout['margins']) => numberIn(margins[side], MARGIN_LIMITS.min, MARGIN_LIMITS.max) ?? DEFAULT_LAYOUT.margins[side]
  const header = headerFooterOf(value.header)
  const footer = headerFooterOf(value.footer)
  return {
    margins: { top: margin('top'), right: margin('right'), bottom: margin('bottom'), left: margin('left') },
    font: normalizeFontFamily(value.font) ?? DEFAULT_LAYOUT.font,
    fontSize: parseFontSize(value.fontSize) ?? DEFAULT_LAYOUT.fontSize,
    lineHeight: numberIn(value.lineHeight, LINE_HEIGHT_LIMITS.min, LINE_HEIGHT_LIMITS.max, 0.05) ?? DEFAULT_LAYOUT.lineHeight,
    paragraphAfter: numberIn(value.paragraphAfter, 0, SPACING_MAX) ?? DEFAULT_LAYOUT.paragraphAfter,
    ...(header ? { header } : {}),
    ...(footer ? { footer } : {}),
  }
}

// ── Table grids ─────────────────────────────────────────────────────────────

/**
 * One cell position of a table row, in column order. A merged cell (rowspan) appears in each row it covers:
 * `first` in its own row, then as the continuation in the rows below (`last` in its bottom row).
 */
export interface TableSlot {
  col: number
  colspan: number
  rowspan: number
  cell: DocTableCell
  first: boolean
  last: boolean
}

function placeCells(rows: DocTableRow[]) {
  const occupied: boolean[][] = rows.map(() => [])
  const slots: TableSlot[][] = rows.map(() => [])
  rows.forEach((row, r) => {
    let col = 0
    for (const cell of row.content) {
      while (occupied[r][col]) col += 1
      const colspan = Math.max(1, cell.attrs?.colspan ?? 1)
      const rowspan = Math.max(1, Math.min(cell.attrs?.rowspan ?? 1, rows.length - r))
      for (let dr = 0; dr < rowspan; dr++) {
        for (let dc = 0; dc < colspan; dc++) occupied[r + dr][col + dc] = true
        slots[r + dr].push({ col, colspan, rowspan, cell, first: dr === 0, last: dr === rowspan - 1 })
      }
      col += colspan
    }
  })
  for (const row of slots) row.sort((a, b) => a.col - b.col)
  return { occupied, slots }
}

/** The number of columns of a table and how many each row covers (its cells plus merged cells from above). */
export function tableGrid(rows: DocTableRow[]) {
  const { occupied } = placeCells(rows)
  return { columns: Math.max(0, ...occupied.map((cols) => cols.length)), covered: occupied.map((cols) => cols.filter(Boolean).length) }
}

/** The cells of each row in column order, merged cells repeated in the rows they cover. */
export function tableSlots(table: DocTable): TableSlot[][] {
  return placeCells(table.content).slots
}

/**
 * Relative column widths of a table: the editor's column widths where set, the average of the others where not
 * (the screen and the PDF both stretch the table to the line's width in these proportions).
 */
export function tableColumnWidths(table: DocTable): number[] {
  const slots = tableSlots(table)
  const columns = Math.max(0, ...slots.map((row) => row.reduce((end, slot) => Math.max(end, slot.col + slot.colspan), 0)))
  const widths: number[] = Array.from({ length: columns }, () => 0)
  for (const row of slots) {
    for (const slot of row) {
      if (!slot.first) continue
      const given = slot.cell.attrs?.colwidth ?? []
      for (let i = 0; i < slot.colspan; i++) if (given[i] && !widths[slot.col + i]) widths[slot.col + i] = given[i]
    }
  }
  const known = widths.filter((width) => width > 0)
  const fallback = known.length ? known.reduce((sum, width) => sum + width, 0) / known.length : 1
  return widths.map((width) => (width > 0 ? width : fallback))
}

// ── Pricing tables ──────────────────────────────────────────────────────────

/** The column of each type in a pricing table (from its first row; a merged cell gives its first column). */
export function pricingColumns(table: DocTable): Partial<Record<PricingRole, number>> {
  const columns: Partial<Record<PricingRole, number>> = {}
  for (const slot of tableSlots(table)[0] ?? []) {
    const role = slot.cell.attrs?.role
    if (slot.first && isPricingRole(role) && columns[role] === undefined) columns[role] = slot.col
  }
  return columns
}

/** The plain text of a cell (paragraphs and list items on their own lines; fields and tokens left out). */
export function cellPlainText(cell: { content?: unknown } | undefined): string {
  const lines: string[] = []
  const inline = (nodes: unknown) =>
    (Array.isArray(nodes) ? nodes : [])
      .map((node) => (isObject(node) ? (node.type === 'text' && typeof node.text === 'string' ? node.text : node.type === 'hardBreak' ? '\n' : '') : ''))
      .join('')
  const visit = (nodes: unknown) => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      if (!isObject(node)) continue
      if (node.type === 'paragraph' || node.type === 'heading') lines.push(inline(node.content))
      else visit(node.content)
    }
  }
  visit(cell?.content)
  return lines.join('\n').trim()
}

/**
 * The rows of a pricing table below its first row, with their options and the text of each typed column. Without
 * a description column, the lines under an item's name are its description.
 */
export function pricingRows(table: DocTable): Array<PricingRowText & { row: number }> {
  const columns = pricingColumns(table)
  const slots = tableSlots(table)
  return table.content.flatMap((row, index) => {
    const options = row.attrs?.item
    if (index === 0 || !options || typeof options.id !== 'string') return []
    const textAt = (role: PricingRole) => {
      const col = columns[role]
      const slot = col === undefined ? undefined : slots[index]?.find((entry) => entry.first && entry.col === col)
      return slot ? cellPlainText(slot.cell) : ''
    }
    const [name = '', ...rest] = textAt('item').split('\n')
    return [{ row: index, options, name, description: columns.description !== undefined ? textAt('description') : rest.join('\n').trim(), price: textAt('price'), qty: textAt('qty'), discount: textAt('discount') }]
  })
}

/** The items of a pricing table: its rows with a unit price, in order (other rows are headings or notes). */
export function pricingItemsOf(table: DocTable): PricingItem[] {
  const discount = pricingColumns(table).discount !== undefined
  return pricingRows(table).flatMap((row) => {
    const item = pricingItemOf(row, discount)
    return item ? [item] : []
  })
}

/** What a pricing table counts with: its items, whether it has a discount column, and its tax line. */
export function pricingOptionsOf(table: DocTable): PricingOptions {
  const tax = table.attrs?.pricing?.tax
  return { items: pricingItemsOf(table), ...(pricingColumns(table).discount !== undefined ? { discount: true as const } : {}), ...(tax ? { tax } : {}) }
}

/** The form field a pricing table is. */
export function pricingFieldOf(table: DocTable): FormField {
  const { tax: _tax, ...base } = table.attrs?.pricing ?? { key: '', label: 'Pricing' }
  return { ...base, type: 'pricing', ...pricingOptionsOf(table) }
}

/** Column headings of a new pricing table. */
export const PRICING_HEADINGS: Record<PricingRole, string> = { item: 'Item', description: 'Description', price: 'Unit price', qty: 'Qty', discount: 'Discount', amount: 'Amount' }
/** Columns whose cells are right-aligned in a new pricing table. */
const NUMERIC_ROLES = new Set<PricingRole>(['price', 'qty', 'discount', 'amount'])
/** Starting column widths of a new pricing table (proportions; the item gets the most room). */
const PRICING_WIDTHS: Record<PricingRole, number> = { item: 200, description: 150, price: 95, qty: 55, discount: 70, amount: 105 }

/**
 * A pricing table holding these items: a first row naming the columns (item, description when an item has one,
 * unit price, quantity, discount when asked, amount), then a row per item. Used for new pricing tables and when a
 * field list becomes a document.
 */
export function pricingTableNode(pricing: DocPricing, options: PricingOptions): DocTable {
  const roles: PricingRole[] = ['item', ...(options.items.some((item) => item.description) ? (['description'] as const) : []), 'price', 'qty', ...(options.discount ? (['discount'] as const) : []), 'amount']
  const cellOf = (role: PricingRole, value: string, header = false): DocTableCell => ({
    type: header ? 'tableHeader' : 'tableCell',
    ...(header ? { attrs: { role, colwidth: [PRICING_WIDTHS[role]] } } : {}),
    content: [{ type: 'paragraph', ...(NUMERIC_ROLES.has(role) ? { attrs: { textAlign: 'right' as const } } : {}), ...(value ? { content: [{ type: 'text' as const, text: value }] } : {}) }],
  })
  const textOfItem = (role: PricingRole, item: PricingItem) => {
    switch (role) {
      case 'item':
        return item.name
      case 'description':
        return item.description ?? ''
      case 'price':
        return formatCentavos(Math.round(item.price * 100))
      case 'qty':
        return formatQty(item.qty)
      case 'discount':
        return item.discount ? `${formatQty(item.discount)}%` : ''
      default:
        return ''
    }
  }
  const rows: DocTableRow[] = [
    { type: 'tableRow', content: roles.map((role) => cellOf(role, PRICING_HEADINGS[role], true)) },
    ...options.items.map((item): DocTableRow => {
      const { id, optional, selected, editableQty, minQty, maxQty } = item
      const rowOptions = parseRowOptions({ optional, selected, editableQty, minQty, maxQty }, id)
      return { type: 'tableRow', attrs: { item: rowOptions }, content: roles.map((role) => cellOf(role, textOfItem(role, item))) }
    }),
  ]
  return { type: 'table', attrs: { pricing: { ...pricing, ...(options.tax ? { tax: options.tax } : {}) } }, content: rows }
}

/**
 * A document from before pricing tables became tables (the `pricingTable` block of 2026-12-10, items in its
 * attributes) with each such block replaced by the same pricing table as a table: same key, settings, item ids and
 * tax, so answers given to it still fit. Applied when a document is parsed, opened in the editor or rendered (stored
 * versions keep the old shape).
 */
export function upgradeDocument<T>(document: T): T {
  let changed = false
  const visit = (node: unknown): unknown => {
    if (!isObject(node)) return node
    if (node.type === 'pricingTable') {
      changed = true
      const attrs = isObject(node.attrs) ? node.attrs : {}
      const parsed = parsePricing({ items: attrs.items, discount: attrs.discount, tax: attrs.tax })
      if ('error' in parsed) return { type: 'paragraph' }
      const settings = {
        key: typeof attrs.key === 'string' ? attrs.key : '',
        label: typeof attrs.label === 'string' && attrs.label ? attrs.label : 'Pricing',
        ...(typeof attrs.help === 'string' && attrs.help ? { help: attrs.help } : {}),
        ...(attrs.required === true ? { required: true } : {}),
        ...(isObject(attrs.requiredIf) ? { requiredIf: attrs.requiredIf as Condition } : {}),
        ...(attrs.filledBy === 'staff' ? { filledBy: 'staff' as const } : {}),
      }
      const table = pricingTableNode(settings, parsed.options)
      return typeof attrs.id === 'string' ? { ...table, attrs: { ...table.attrs, id: attrs.id } } : table
    }
    if (!Array.isArray(node.content)) return node
    const content = node.content.map(visit)
    return changed ? { ...node, content } : node
  }
  const upgraded = visit(document)
  return (changed ? upgraded : document) as T
}

export interface DocumentParseOptions {
  /** Returns the stored URL of an allowed image (the template's own uploads), or null to drop the image. */
  normalizeImage?: (src: string) => string | null
}

export type DocumentParseResult = { ok: true; document: FormDocument; fields: FormField[] } | { ok: false; error: string }

/**
 * Validates and cleans a form document. Unknown nodes keep their text as a paragraph, unknown marks and attributes
 * are dropped, images outside the template's own uploads are removed. Fails on malformed fields (bad or repeated
 * keys), unknown structure the form cannot work without, or size limits.
 */
export function parseFormDocument(input: unknown, options: DocumentParseOptions = {}): DocumentParseResult {
  if (!isObject(input) || input.type !== 'doc') return { ok: false, error: 'The document is not valid.' }
  const value = upgradeDocument(input)

  let nodes = 0
  let characters = 0
  let images = 0
  const keys = new Set<string>()
  const tokenKeys = new Set<string>()

  const count = () => {
    nodes += 1
    if (nodes > DOCUMENT_LIMITS.nodes) throw new DocumentError('The document is too long.')
  }
  const claim = (key: string, label: string) => {
    if (!KEY_PATTERN.test(key) || key.startsWith('t_')) throw new DocumentError(`The field "${label}" has an invalid key.`)
    if (keys.has(key)) throw new DocumentError(`The field key "${key}" is used twice ("${label}").`)
    keys.add(key)
  }
  const common = (attrs: Record<string, unknown>): FieldCommon => {
    const label = text(attrs.label, SCHEMA_LIMITS.label) || 'Untitled field'
    const key = text(attrs.key, 40)
    const help = text(attrs.help, SCHEMA_LIMITS.help)
    const requiredIf = conditionOf(attrs.requiredIf)
    return {
      key,
      label,
      ...(help ? { help } : {}),
      ...(attrs.required === true ? { required: true } : {}),
      ...(requiredIf ? { requiredIf } : {}),
      ...(attrs.filledBy === 'staff' ? { filledBy: 'staff' as const } : {}),
    }
  }

  function marksOf(raw: unknown): DocText['marks'] {
    if (!Array.isArray(raw)) return undefined
    const marks: DocMark[] = []
    const has = (type: string) => marks.some((mark) => mark.type === type)
    for (const mark of raw) {
      if (!isObject(mark) || typeof mark.type !== 'string' || has(mark.type)) continue
      switch (mark.type) {
        case 'bold':
        case 'italic':
        case 'underline':
        case 'strike':
        case 'superscript':
        case 'subscript':
          marks.push({ type: mark.type })
          break
        case 'highlight': {
          const color = normalizeColor(isObject(mark.attrs) ? mark.attrs.color : null)
          marks.push(color ? { type: 'highlight', attrs: { color } } : { type: 'highlight' })
          break
        }
        case 'textStyle': {
          const attrs = isObject(mark.attrs) ? mark.attrs : {}
          const style: DocTextStyle = {}
          const fontFamily = normalizeFontFamily(attrs.fontFamily)
          if (fontFamily) style.fontFamily = fontFamily
          const fontSize = parseFontSize(attrs.fontSize)
          if (fontSize !== null) style.fontSize = `${fontSize}pt`
          const color = normalizeColor(attrs.color)
          if (color) style.color = color
          if (Object.keys(style).length) marks.push({ type: 'textStyle', attrs: style })
          break
        }
      }
    }
    // A text can't be both raised and lowered
    if (has('superscript') && has('subscript')) marks.splice(marks.findIndex((mark) => mark.type === 'subscript'), 1)
    marks.sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type))
    return marks.length ? marks : undefined
  }

  /** The options of a field kind: prefill (not for staff fields), format, number limits, choices. */
  function kindOptions(kind: InlineFieldKind | 'longText', attrs: Record<string, unknown>, base: FieldCommon) {
    const options: Pick<InlineFieldAttrs, 'prefill' | 'format' | 'integer' | 'min' | 'max' | 'options'> = {}
    const prefill = prefillOf(attrs.prefill)
    if (prefill && base.filledBy !== 'staff') options.prefill = prefill
    if (kind === 'text' && (attrs.format === 'email' || attrs.format === 'phone')) options.format = attrs.format
    if (kind === 'number') {
      if (attrs.integer === true) options.integer = true
      if (typeof attrs.min === 'number' && Number.isFinite(attrs.min)) options.min = attrs.min
      if (typeof attrs.max === 'number' && Number.isFinite(attrs.max)) options.max = attrs.max
    }
    if (kind === 'select') {
      const choices = Array.isArray(attrs.options) ? attrs.options.map((option) => text(option, 120)).filter(Boolean).slice(0, SCHEMA_LIMITS.options) : []
      if (choices.length === 0) throw new DocumentError(`Add the choices of "${base.label}".`)
      options.options = choices
    }
    return options
  }

  function inlineField(attrs: Record<string, unknown>): DocField {
    const kind = (INLINE_FIELD_KINDS as readonly string[]).includes(attrs.kind as string) ? (attrs.kind as InlineFieldKind) : 'text'
    const base = common(attrs)
    claim(base.key, base.label)
    const field: InlineFieldAttrs = { ...base, kind }
    // Medium is the default width (left out, so documents compare equal after a trip through the editor)
    if (attrs.size === 'short' || attrs.size === 'long') field.size = attrs.size
    Object.assign(field, kindOptions(kind, attrs, base))
    return { type: 'field', attrs: field }
  }

  function inline(raw: unknown, depth: number): DocInline[] {
    if (depth > DOCUMENT_LIMITS.depth) throw new DocumentError('The document is nested too deeply.')
    if (!Array.isArray(raw)) return []
    const out: DocInline[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
      switch (node.type) {
        case 'text': {
          if (typeof node.text !== 'string' || !node.text) break
          characters += node.text.length
          if (characters > DOCUMENT_LIMITS.characters) throw new DocumentError('The document is too long.')
          const marks = marksOf(node.marks)
          out.push(marks ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text })
          break
        }
        case 'hardBreak':
          out.push({ type: 'hardBreak' })
          break
        case 'field':
          out.push(inlineField(isObject(node.attrs) ? node.attrs : {}))
          break
        case 'token': {
          const binding = prefillOf(isObject(node.attrs) ? node.attrs.binding : undefined)
          if (!binding) break
          // The token's value is stored under its own key; a field may not use it
          const key = tokenKey(binding)
          if (!tokenKeys.has(key)) {
            if (keys.has(key)) throw new DocumentError(`The key "${key}" is reserved for a merge field.`)
            keys.add(key)
            tokenKeys.add(key)
          }
          out.push({ type: 'token', attrs: { binding } })
          break
        }
        case 'controlNo':
          out.push({ type: 'controlNo' })
          break
        default:
          out.push(...inline(node.content, depth + 1))
      }
    }
    return out
  }

  function paragraph(node: Record<string, unknown>, depth: number): DocParagraph {
    const content = inline(node.content, depth + 1)
    const format = blockFormatOf(node.attrs)
    return { type: 'paragraph', ...(Object.keys(format).length ? { attrs: format } : {}), ...(content.length ? { content } : {}) }
  }

  function list(node: Record<string, unknown>, depth: number): DocList | null {
    const items: DocListItem[] = []
    for (const item of Array.isArray(node.content) ? node.content : []) {
      if (!isObject(item)) continue
      count()
      const content = textBlocks(item.content, depth + 1).flatMap((child): Array<DocParagraph | DocList> =>
        child.type === 'heading' ? [{ type: 'paragraph', ...(child.content ? { content: child.content } : {}) }] : [child]
      )
      items.push({ type: 'listItem', content: content.length ? content : [{ type: 'paragraph' }] })
    }
    if (!items.length) return null
    const start = isObject(node.attrs) && Number.isInteger(node.attrs.start) && (node.attrs.start as number) > 1 ? Math.min(node.attrs.start as number, 10000) : undefined
    return node.type === 'orderedList' && start ? { type: 'orderedList', attrs: { start }, content: items } : { type: node.type as DocList['type'], content: items }
  }

  /** Paragraphs, headings and lists (unknown blocks keep their text). */
  function textBlocks(raw: unknown, depth: number): DocTextBlock[] {
    if (depth > DOCUMENT_LIMITS.depth) throw new DocumentError('The document is nested too deeply.')
    if (!Array.isArray(raw)) return []
    const out: DocTextBlock[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
      if (node.type === 'paragraph') out.push(paragraph(node, depth))
      else if (node.type === 'heading') {
        const level = isObject(node.attrs) && (node.attrs.level === 1 || node.attrs.level === 3) ? node.attrs.level : 2
        const content = inline(node.content, depth + 1)
        out.push({ type: 'heading', attrs: { level: level as 1 | 2 | 3, ...blockFormatOf(node.attrs) }, ...(content.length ? { content } : {}) })
      } else if (node.type === 'bulletList' || node.type === 'orderedList') {
        const parsed = list(node, depth)
        if (parsed) out.push(parsed)
      } else {
        const content = inline(node.content, depth + 1)
        if (content.length) out.push({ type: 'paragraph', content })
      }
    }
    return out
  }

  function cellContent(raw: unknown, depth: number): Array<DocParagraph | DocList> {
    const content = textBlocks(raw, depth).flatMap((child): Array<DocParagraph | DocList> =>
      child.type === 'heading' ? [{ type: 'paragraph', ...(child.content ? { content: child.content } : {}) }] : [child]
    )
    return content.length ? content : [{ type: 'paragraph' }]
  }

  function table(node: Record<string, unknown>, depth: number): DocTable | null {
    const attrs = isObject(node.attrs) ? node.attrs : {}
    // A pricing table is a field: its key is claimed before the fields inside its cells
    const pricingRaw = isObject(attrs.pricing) ? attrs.pricing : null
    const pricingBase = pricingRaw ? common(pricingRaw) : null
    if (pricingBase) claim(pricingBase.key, pricingBase.label)
    const rows: DocTableRow[] = []
    const rawRows = (Array.isArray(node.content) ? node.content : []).filter((row): row is Record<string, unknown> => isObject(row) && row.type === 'tableRow')
    // Item ids of a pricing table's rows: kept when valid and not repeated, else the next free one
    const itemIds = new Set<string>()
    const rawIds = rawRows.map((row, index) => {
      const id = index > 0 && isObject(row.attrs) && isObject(row.attrs.item) ? row.attrs.item.id : undefined
      if (typeof id !== 'string' || !ITEM_ID_PATTERN.test(id) || itemIds.has(id)) return null
      itemIds.add(id)
      return id
    })
    const roles = new Set<PricingRole>()
    for (const [rowIndex, row] of rawRows.entries()) {
      count()
      const rowAttrs = isObject(row.attrs) ? row.attrs : {}
      const rowHeight = numberIn(rowAttrs.height, TABLE_SIZE.rowHeight.min, TABLE_SIZE.rowHeight.max)
      let item: PricingRowOptions | undefined
      if (pricingBase && rowIndex > 0) {
        let id = rawIds[rowIndex]
        if (!id) {
          id = nextItemId(itemIds)
          itemIds.add(id)
        }
        item = parseRowOptions(rowAttrs.item, id)
      }
      const cells: DocTableCell[] = []
      for (const cell of Array.isArray(row.content) ? row.content : []) {
        if (!isObject(cell) || (cell.type !== 'tableCell' && cell.type !== 'tableHeader')) continue
        count()
        const cellAttrs = isObject(cell.attrs) ? cell.attrs : {}
        const colspan = Number.isInteger(cellAttrs.colspan) ? Math.min(DOCUMENT_LIMITS.colspan, Math.max(1, cellAttrs.colspan as number)) : 1
        // A merged cell never reaches past the last row
        const rowspan = Number.isInteger(cellAttrs.rowspan) ? Math.min(rawRows.length - rowIndex, DOCUMENT_LIMITS.tableRows, Math.max(1, cellAttrs.rowspan as number)) : 1
        const colwidth = Array.isArray(cellAttrs.colwidth)
          ? cellAttrs.colwidth.filter((width): width is number => typeof width === 'number' && Number.isFinite(width) && width > 0).map((width) => Math.min(2000, Math.round(width)))
          : []
        const background = normalizeColor(cellAttrs.background)
        // A pricing table's column types are on its first row (each type once)
        const role = pricingBase && rowIndex === 0 && isPricingRole(cellAttrs.role) && !roles.has(cellAttrs.role) ? cellAttrs.role : null
        if (role) roles.add(role)
        const kept = {
          ...(colspan > 1 ? { colspan } : {}),
          ...(rowspan > 1 ? { rowspan } : {}),
          ...(colwidth.length ? { colwidth } : {}),
          ...(background ? { background } : {}),
          ...(role ? { role } : {}),
        }
        cells.push({ type: cell.type, ...(Object.keys(kept).length ? { attrs: kept } : {}), content: cellContent(cell.content, depth + 2) })
      }
      const keptRow = { ...(rowHeight !== undefined ? { height: rowHeight } : {}), ...(item ? { item } : {}) }
      rows.push({ type: 'tableRow', ...(Object.keys(keptRow).length ? { attrs: keptRow } : {}), content: cells })
    }
    // Rows whose cells are all covered by merged cells above are kept (they are part of the grid); empty tables go
    if (!rows.some((row) => row.content.length)) return null
    if (rows.length > DOCUMENT_LIMITS.tableRows) throw new DocumentError(`A table can have at most ${DOCUMENT_LIMITS.tableRows} rows.`)
    const grid = tableGrid(rows)
    if (grid.columns > DOCUMENT_LIMITS.tableColumns) throw new DocumentError(`A table can have at most ${DOCUMENT_LIMITS.tableColumns} columns.`)
    // Every row covers the same number of columns (cells merged from rows above count)
    rows.forEach((row, index) => {
      for (let missing = grid.columns - grid.covered[index]; missing > 0; missing--) row.content.push({ type: 'tableCell', content: [{ type: 'paragraph' }] })
    })
    // A narrower table keeps its width and position; full width (the default) is left out
    const width = numberIn(attrs.width, TABLE_SIZE.width.min, TABLE_SIZE.width.max, 1)
    const narrow = width !== undefined && width < TABLE_SIZE.width.max
    const align = attrs.align === 'center' || attrs.align === 'right' ? attrs.align : null
    const kept: NonNullable<DocTable['attrs']> = {
      ...(attrs.borders === 'none' ? { borders: 'none' as const } : {}),
      ...(narrow ? { width } : {}),
      ...(narrow && align ? { align } : {}),
    }
    const parsed: DocTable = { type: 'table', ...(Object.keys(kept).length ? { attrs: kept } : {}), content: rows }
    if (pricingBase) {
      const tax = parseTax(pricingRaw?.tax)
      parsed.attrs = { ...parsed.attrs, pricing: { ...pricingBase, ...(tax ? { tax } : {}) } }
      const columns = pricingColumns(parsed)
      if (columns.price === undefined) throw new DocumentError(`${pricingBase.label}: choose the column that holds the unit price (Column type in the properties).`)
      // Amounts are always counted (on screen and in the PDF), never stored
      if (columns.amount !== undefined) {
        const slots = tableSlots(parsed)
        slots.forEach((row, index) => {
          if (index === 0) return
          const slot = row.find((entry) => entry.first && entry.col === columns.amount)
          if (slot) slot.cell.content = [{ type: 'paragraph', ...(slot.cell.content[0]?.type === 'paragraph' && slot.cell.content[0].attrs ? { attrs: slot.cell.content[0].attrs } : {}) }]
        })
      }
      const items = pricingItemsOf(parsed)
      if (items.length === 0) throw new DocumentError(`${pricingBase.label}: add at least one item with a unit price.`)
      if (items.length > PRICING_LIMITS.items) throw new DocumentError(`${pricingBase.label}: a pricing table can have at most ${PRICING_LIMITS.items} items.`)
    }
    return parsed
  }

  function flowBlock(node: Record<string, unknown>, depth: number): DocFlowBlock | DocFlowBlock[] | null {
    const attrs = isObject(node.attrs) ? node.attrs : {}
    switch (node.type) {
      case 'paragraph':
      case 'heading':
      case 'bulletList':
      case 'orderedList':
        return textBlocks([node], depth)
      case 'table':
        return table(node, depth)
      case 'image': {
        const src = typeof attrs.src === 'string' && options.normalizeImage ? options.normalizeImage(attrs.src) : null
        if (!src) return null
        images += 1
        if (images > DOCUMENT_LIMITS.images) throw new DocumentError(`Add at most ${DOCUMENT_LIMITS.images} images.`)
        const alt = text(attrs.alt, 200)
        const width = typeof attrs.width === 'number' && Number.isFinite(attrs.width) ? Math.min(100, Math.max(10, Math.round(attrs.width))) : undefined
        const align = attrs.align === 'left' || attrs.align === 'right' ? attrs.align : undefined
        return { type: 'image', attrs: { src, ...(alt ? { alt } : {}), ...(width && width !== 100 ? { width } : {}), ...(align ? { align } : {}) } }
      }
      case 'longText': {
        const base = common(attrs)
        claim(base.key, base.label)
        const prefill = base.filledBy === 'staff' ? undefined : prefillOf(attrs.prefill)
        const lines = Number.isInteger(attrs.lines) ? Math.min(12, Math.max(2, attrs.lines as number)) : 3
        return { type: 'longText', attrs: { ...base, lines, ...(prefill ? { prefill } : {}) } }
      }
      case 'acknowledgement': {
        const base = common(attrs)
        claim(base.key, base.label)
        const statement = text(attrs.statement, SCHEMA_LIMITS.statement) || base.label
        return { type: 'acknowledgement', attrs: { ...base, statement } }
      }
      case 'signatureBlock': {
        const base = common(attrs)
        if (base.key.length > SIGNATURE_KEY_MAX) throw new DocumentError(`The signature "${base.label}" has a key that is too long.`)
        const withName = attrs.withName !== false
        const withDate = attrs.withDate === true
        const keysOf = signatureKeys(base.key)
        claim(keysOf.signature, base.label)
        if (withName) claim(keysOf.name, base.label)
        if (withDate) claim(keysOf.date, base.label)
        const caption = text(attrs.caption, 120)
        return { type: 'signatureBlock', attrs: { ...base, withName, withDate, ...(caption ? { caption } : {}) } }
      }
      case 'repeatingTable': {
        const base = common(attrs)
        claim(base.key, base.label)
        const columns = (Array.isArray(attrs.columns) ? attrs.columns : [])
          .filter(isObject)
          .slice(0, SCHEMA_LIMITS.columns)
          .map((column) => ({
            label: text(column.label, 80) || 'Column',
            type: column.type === 'number' ? ('number' as const) : ('text' as const),
            ...(column.required === true ? { required: true } : {}),
          }))
        if (columns.length === 0) throw new DocumentError(`Add the columns of "${base.label}".`)
        const maxRows = Number.isInteger(attrs.maxRows) ? Math.min(SCHEMA_LIMITS.rows, Math.max(1, attrs.maxRows as number)) : 10
        const pdfRows = Number.isInteger(attrs.pdfRows) ? Math.min(maxRows, Math.max(1, attrs.pdfRows as number)) : Math.min(maxRows, 5)
        return { type: 'repeatingTable', attrs: { ...base, columns, maxRows, pdfRows } }
      }
      case 'notice': {
        const content = textBlocks(node.content, depth + 1)
        return content.length ? { type: 'notice', content } : null
      }
      case 'horizontalRule':
        return { type: 'horizontalRule' }
      default: {
        const content = inline(node.content, depth + 1)
        return content.length ? { type: 'paragraph', content } : null
      }
    }
  }

  function flowBlocks(raw: unknown, depth: number): DocFlowBlock[] {
    if (depth > DOCUMENT_LIMITS.depth) throw new DocumentError('The document is nested too deeply.')
    if (!Array.isArray(raw)) return []
    const out: DocFlowBlock[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
      if (node.type === 'columns' || node.type === 'pageBreak') continue // not inside columns
      const block = flowBlock(node, depth)
      if (Array.isArray(block)) out.push(...block)
      else if (block) out.push(block)
    }
    return out
  }

  const ids = new Set<string>()

  function blocks(raw: unknown): DocBlock[] {
    if (!Array.isArray(raw)) return []
    const out: DocBlock[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
      const before = out.length
      if (node.type === 'pageBreak') {
        out.push({ type: 'pageBreak' })
      } else if (node.type === 'columns') {
        const columns = (Array.isArray(node.content) ? node.content : []).filter(isObject).slice(0, 2)
        const parsed = columns.map((column): DocColumn => {
          count()
          const content = flowBlocks(column.content, 3)
          return { type: 'column', content: content.length ? content : [{ type: 'paragraph' }] }
        })
        while (parsed.length < 2) parsed.push({ type: 'column', content: [{ type: 'paragraph' }] })
        out.push({ type: 'columns', content: [parsed[0], parsed[1]] })
      } else {
        const block = flowBlock(node, 2)
        if (Array.isArray(block)) out.push(...block)
        else if (block) out.push(block)
      }
      // The block's id (free fields are pinned to it), kept on the block it became when valid and not taken
      const id = isObject(node.attrs) ? node.attrs.id : undefined
      if (out.length > before && typeof id === 'string' && BLOCK_ID_PATTERN.test(id) && !ids.has(id)) {
        ids.add(id)
        const block = out[before] as unknown as { attrs?: Record<string, unknown> }
        block.attrs = { ...(block.attrs ?? {}), id }
      }
    }
    return out
  }

  function floatingFields(raw: Array<Record<string, unknown>>, content: DocBlock[]): FloatingField[] {
    if (!raw.length) return []
    if (!content.length) throw new DocumentError('Free fields need something on the page to be placed on.')
    // Fields whose block is gone are pinned to the first block (which gets an id if it has none)
    let first = (content[0].attrs as DocBlockId | undefined)?.id
    if (!first) {
      let n = 1
      while (ids.has(`b${n}`)) n += 1
      first = `b${n}`
      ids.add(first)
      const block = content[0] as unknown as { attrs?: Record<string, unknown> }
      block.attrs = { ...(block.attrs ?? {}), id: first }
    }
    const out: FloatingField[] = []
    for (const item of raw.slice(0, DOCUMENT_LIMITS.fields)) {
      count()
      const kind = (FLOATING_KINDS as readonly string[]).includes(item.kind as string) ? (item.kind as FloatingKind) : 'text'
      const attrs = isObject(item.attrs) ? item.attrs : {}
      const base = common(attrs)
      claim(base.key, base.label)
      const field: FloatingAttrs = { ...base }
      if (kind !== 'checkbox' && kind !== 'signature') Object.assign(field, kindOptions(kind === 'longText' ? 'longText' : kind, attrs, base))
      if (kind === 'checkbox') {
        const statement = text(attrs.statement, SCHEMA_LIMITS.statement)
        if (statement) field.statement = statement
      }
      const fontSize = numberIn(attrs.fontSize, FONT_SIZE_LIMITS.min, FONT_SIZE_LIMITS.max)
      if (fontSize !== undefined) field.fontSize = fontSize
      const size = FLOATING_SIZES[kind]
      out.push({
        anchor: typeof item.anchor === 'string' && ids.has(item.anchor) ? item.anchor : first,
        x: numberIn(item.x, 0, FLOATING_LIMITS.x) ?? 0,
        y: numberIn(item.y, FLOATING_LIMITS.yMin, FLOATING_LIMITS.yMax) ?? 0,
        w: numberIn(item.w, FLOATING_MIN.w, FLOATING_LIMITS.w) ?? size.w,
        h: numberIn(item.h, FLOATING_MIN.h, FLOATING_LIMITS.h) ?? size.h,
        kind,
        attrs: field,
      })
    }
    return out
  }

  try {
    const docAttrs = isObject(value.attrs) ? value.attrs : {}
    const rawFloating = Array.isArray(docAttrs.floating) ? docAttrs.floating.filter(isObject) : []
    const anchors = new Set(rawFloating.map((item) => item.anchor).filter((anchor): anchor is string => typeof anchor === 'string'))
    const content = blocks(value.content)
    // The editor always leaves an empty paragraph at the end (kept when a free field is pinned to it)
    const isLoose = (block: DocBlock | undefined) =>
      block?.type === 'paragraph' && !block.content && !(block.attrs?.id && anchors.has(block.attrs.id))
    while (content.length && isLoose(content[content.length - 1])) content.pop()
    const layout = parseDocumentLayout(docAttrs.layout)
    const floating = floatingFields(rawFloating, content)
    const documentAttrs = { ...(layout ? { layout } : {}), ...(floating.length ? { floating } : {}) }
    const document: FormDocument = { type: 'doc', ...(Object.keys(documentAttrs).length ? { attrs: documentAttrs } : {}), content }
    const fields = extractDocumentFields(document)
    if (fields.length === 0) throw new DocumentError('Add at least one field to the form.')
    if (fields.length > DOCUMENT_LIMITS.fields) throw new DocumentError(`A form can have at most ${DOCUMENT_LIMITS.fields} fields.`)
    // Conditions may only name fields of this form
    for (const field of fields) {
      const condition = field.requiredIf
      if (!condition) continue
      const named = 'anyYes' in condition ? condition.anyYes : 'equals' in condition ? [condition.equals.key] : [condition.filled]
      if (named.some((key) => !keys.has(key) || key === field.key)) throw new DocumentError(`The condition of "${field.label}" names a field that does not exist.`)
    }
    return { ok: true, document, fields }
  } catch (error) {
    if (error instanceof DocumentError) return { ok: false, error: error.message }
    throw error
  }
}

// ── Fields of a document ────────────────────────────────────────────────────

/** Walks every node of a document (depth first, in reading order). */
export function walkDocument(document: FormDocument, visit: (node: DocBlock | DocInline | DocColumn | DocListItem | DocTableRow | DocTableCell) => void) {
  const walk = (node: DocBlock | DocInline | DocColumn | DocListItem | DocTableRow | DocTableCell) => {
    visit(node)
    const content = (node as { content?: unknown }).content
    if (Array.isArray(content)) for (const child of content) walk(child as DocBlock)
  }
  for (const block of document.content) walk(block)
}

function fieldFromInline(attrs: InlineFieldAttrs): FormField {
  const { kind, size: _size, options, format, min, max, integer, prefill, ...base } = attrs
  const shared = { ...base, ...(prefill ? { prefill } : {}) }
  switch (kind) {
    case 'text':
      return { ...shared, type: 'text', maxLength: 200, ...(format ? { format } : {}) }
    case 'number':
      return { ...shared, type: 'number', ...(integer ? { integer } : {}), ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }
    case 'select':
      return { ...shared, type: 'select', options: (options ?? []).map((label, index) => ({ value: `o${index + 1}`, label })) }
    case 'yes_no':
      return { ...shared, type: 'yes_no' }
    default:
      return { ...shared, type: kind }
  }
}

/** The form field of a free (floating) field. Long text boxes get one line per 16pt of height. */
function floatingFormField(item: FloatingField): FormField {
  const { fontSize: _fontSize, statement, prefill, format, options, min, max, integer, ...base } = item.attrs
  switch (item.kind) {
    case 'checkbox':
      return { ...base, type: 'checkbox', statement: statement || base.label }
    case 'signature':
      return { ...base, type: 'signature' }
    case 'longText':
      return { ...base, type: 'textarea', maxLength: 4000, lines: Math.min(12, Math.max(2, Math.round(item.h / 16))), ...(prefill ? { prefill } : {}) }
    default:
      return fieldFromInline({ ...base, kind: item.kind, prefill, format, options, min, max, integer })
  }
}

/** The free fields pinned to each block, in reading order (top to bottom, then left to right). */
export function floatingByAnchor(document: FormDocument) {
  const map = new Map<string, FloatingField[]>()
  for (const item of document.attrs?.floating ?? []) map.set(item.anchor, [...(map.get(item.anchor) ?? []), item])
  for (const items of map.values()) items.sort((a, b) => a.y - b.y || a.x - b.x)
  return map
}

/**
 * The fields of a document, in reading order: what is validated, prefilled and stored (D38). Free fields follow the
 * fields of the block they are pinned to.
 */
export function extractDocumentFields(document: FormDocument): FormField[] {
  const fields: FormField[] = []
  const tokens = new Set<string>()
  const floating = floatingByAnchor(document)
  const visit = (node: DocBlock | DocInline | DocColumn | DocListItem | DocTableRow | DocTableCell) => {
    switch (node.type) {
      case 'field':
        fields.push(fieldFromInline(node.attrs))
        break
      case 'token': {
        const key = tokenKey(node.attrs.binding)
        if (tokens.has(key)) break
        tokens.add(key)
        fields.push({ key, type: 'text', label: PREFILL_LABELS[node.attrs.binding], prefill: node.attrs.binding, maxLength: 500 })
        break
      }
      case 'longText': {
        const { lines, prefill, id: _id, ...base } = node.attrs
        fields.push({ ...base, type: 'textarea', maxLength: 4000, lines: lines ?? 3, ...(prefill ? { prefill } : {}) })
        break
      }
      case 'acknowledgement': {
        const { id: _id, ...attrs } = node.attrs
        fields.push({ ...attrs, type: 'checkbox' })
        break
      }
      case 'signatureBlock': {
        const { withName, withDate, caption: _caption, id: _id, ...base } = node.attrs
        const keys = signatureKeys(base.key)
        fields.push({ ...base, type: 'signature' })
        if (withName) {
          fields.push({
            key: keys.name,
            type: 'text',
            label: `${base.label} — printed name`,
            maxLength: 120,
            ...(base.required ? { required: true } : {}),
            ...(base.filledBy === 'staff' ? { filledBy: 'staff' as const } : { prefill: 'member.name' as const }),
          })
        }
        if (withDate) {
          fields.push({
            key: keys.date,
            type: 'date',
            label: `${base.label} — date`,
            ...(base.required ? { required: true } : {}),
            ...(base.filledBy === 'staff' ? { filledBy: 'staff' as const } : { prefill: 'today' as const }),
          })
        }
        break
      }
      case 'repeatingTable': {
        const { columns, maxRows, pdfRows, id: _id, ...base } = node.attrs
        fields.push({
          ...base,
          type: 'table',
          columns: columns.map((column, index) => ({ key: `c${index + 1}`, label: column.label, type: column.type, ...(column.required ? { required: true } : {}) })),
          maxRows,
          pdfRows,
        })
        break
      }
      case 'table':
        if (node.attrs?.pricing) fields.push(pricingFieldOf(node))
        break
    }
  }
  for (const block of document.content) {
    walkDocument({ type: 'doc', content: [block] }, visit)
    const id = (block.attrs as DocBlockId | undefined)?.id
    for (const item of (id && floating.get(id)) || []) fields.push(floatingFormField(item))
  }
  return fields
}

/** Keys in use (fields, signature parts, tokens, free fields), for the editor's new-key and paste handling. */
export function documentKeys(document: { content?: unknown; attrs?: unknown }) {
  const keys = new Set<string>()
  const floating = isObject(document.attrs) && Array.isArray(document.attrs.floating) ? document.attrs.floating : []
  for (const item of floating) if (isObject(item) && isObject(item.attrs) && typeof item.attrs.key === 'string' && item.attrs.key) keys.add(item.attrs.key)
  const visit = (node: unknown) => {
    if (!isObject(node)) return
    const attrs = isObject(node.attrs) ? node.attrs : {}
    // A pricing table's key is in its settings
    if (isObject(attrs.pricing) && typeof attrs.pricing.key === 'string' && attrs.pricing.key) keys.add(attrs.pricing.key)
    if (typeof attrs.key === 'string' && attrs.key) {
      keys.add(attrs.key)
      if (node.type === 'signatureBlock') {
        const parts = signatureKeys(attrs.key)
        keys.add(parts.name)
        keys.add(parts.date)
      }
    }
    if (Array.isArray(node.content)) node.content.forEach(visit)
  }
  visit(document)
  return keys
}

/** A free key for a new field: `field_1`, `field_2` … (never one already used, signature parts included). */
export function nextDocumentKey(taken: Set<string>, prefix = 'field') {
  let n = 1
  while (taken.has(`${prefix}_${n}`) || taken.has(`${prefix}_${n}_name`) || taken.has(`${prefix}_${n}_date`)) n += 1
  return `${prefix}_${n}`
}

// ── Starter documents ───────────────────────────────────────────────────────

const paragraphOf = (...content: DocInline[]): DocParagraph => ({ type: 'paragraph', content })
const textOf = (value: string, bold = false): DocText => (bold ? { type: 'text', text: value, marks: [{ type: 'bold' }] } : { type: 'text', text: value })

/** A new document form: its title, a short instruction, a few fields and a signature, to edit. */
export function starterDocument(title = 'Request form'): FormDocument {
  return {
    type: 'doc',
    attrs: { layout: DEFAULT_LAYOUT },
    content: [
      { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [textOf(title.slice(0, 200) || 'Request form')] },
      paragraphOf(textOf('Please complete this form and submit it to the property management office.')),
      paragraphOf(textOf('Company: ', true), { type: 'token', attrs: { binding: 'company.name' } }),
      paragraphOf(textOf('Date needed: ', true), { type: 'field', attrs: { key: 'field_1', kind: 'date', label: 'Date needed', required: true } }),
      { type: 'longText', attrs: { key: 'field_2', label: 'Details', required: true, lines: 4 } },
      { type: 'signatureBlock', attrs: { key: 'field_3', label: 'Requested by', required: true, withName: true, withDate: true } },
    ],
  }
}

/** A document built from a field-list form, keeping every key (so its data still fits). */
export function documentFromFields(schema: Pick<FormSchema, 'fields'>): FormDocument {
  const content: DocBlock[] = []
  for (const field of schema.fields) {
    const base: FieldCommon = {
      key: field.key,
      label: field.label,
      ...(field.help ? { help: field.help } : {}),
      ...(field.required ? { required: true } : {}),
      ...(field.requiredIf ? { requiredIf: field.requiredIf } : {}),
      ...(field.filledBy === 'staff' ? { filledBy: 'staff' as const } : {}),
    }
    switch (field.type) {
      case 'section':
        content.push({ type: 'heading', attrs: { level: 2 }, content: [textOf(field.label)] })
        break
      case 'textarea':
        content.push({ type: 'longText', attrs: { ...base, lines: field.lines ?? 3, ...(field.prefill ? { prefill: field.prefill } : {}) } })
        break
      case 'checkbox':
        content.push({ type: 'acknowledgement', attrs: { ...base, statement: field.statement } })
        break
      case 'table':
        content.push({
          type: 'repeatingTable',
          attrs: { ...base, columns: field.columns.map((column) => ({ label: column.label, type: column.type, ...(column.required ? { required: true } : {}) })), maxRows: field.maxRows, pdfRows: field.pdfRows ?? Math.min(field.maxRows, 5) },
        })
        break
      case 'signature':
        if (field.key.length <= SIGNATURE_KEY_MAX) content.push({ type: 'signatureBlock', attrs: { ...base, withName: false, withDate: false } })
        break
      case 'pricing':
        content.push(pricingTableNode(base, { items: field.items, ...(field.discount ? { discount: true as const } : {}), ...(field.tax ? { tax: field.tax } : {}) }))
        break
      default: {
        const attrs: InlineFieldAttrs = {
          ...base,
          kind: field.type,
          ...(field.prefill ? { prefill: field.prefill } : {}),
          ...(field.type === 'text' && field.format ? { format: field.format } : {}),
          ...(field.type === 'select' ? { options: field.options.map((option) => option.label) } : {}),
          ...(field.type === 'number' ? { ...(field.integer ? { integer: true } : {}), ...(field.min !== undefined ? { min: field.min } : {}), ...(field.max !== undefined ? { max: field.max } : {}) } : {}),
        }
        content.push(paragraphOf(textOf(`${field.label}: `, true), { type: 'field', attrs }))
      }
    }
  }
  return { type: 'doc', attrs: { layout: DEFAULT_LAYOUT }, content }
}

// ── Schemas of templates ────────────────────────────────────────────────────

/**
 * Validates a custom form's draft (the template editor's input or a stored draft): a document form
 * (`layout: 'document'`) or a field list (generic layout, `parseFormSchema`).
 */
export function parseTemplateSchema(value: unknown, options: DocumentParseOptions = {}): { schema: FormSchema } | { error: string } {
  if (!isObject(value) || value.layout !== 'document') return parseFormSchema(value)
  const parsed = parseFormDocument(value.document, options)
  if (!parsed.ok) return { error: parsed.error }
  const page = isObject(value.page) ? value.page : {}
  const serial = isObject(value.serial) ? text(value.serial.label, 20) : ''
  return {
    schema: {
      schemaVersion: 1,
      layout: 'document',
      page: { size: page.size === 'LEGAL' ? 'LEGAL' : 'A4', orientation: page.orientation === 'landscape' ? 'landscape' : 'portrait' },
      fields: parsed.fields,
      document: parsed.document,
      ...(serial ? { serial: { label: serial } } : {}),
    },
  }
}

/** A copy of a document with every image source mapped (stored URL ↔ file-route URL for the browser). */
export function mapDocumentImages(document: FormDocument, map: (src: string) => string): FormDocument {
  const visit = (node: unknown): unknown => {
    if (!isObject(node)) return node
    const next: Record<string, unknown> = { ...node }
    if (node.type === 'image' && isObject(node.attrs) && typeof node.attrs.src === 'string') next.attrs = { ...node.attrs, src: map(node.attrs.src) }
    if (Array.isArray(node.content)) next.content = node.content.map(visit)
    return next
  }
  return visit(document) as FormDocument
}
