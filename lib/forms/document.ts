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

/**
 * Document forms (D38): a custom form written as a document — headings, text, lists, tables, images, notices —
 * with fillable fields placed in the text and in tables, signature blocks and repeating tables. The document is a
 * strict whitelist of the Tiptap (ProseMirror) JSON the template editor produces; the server keeps only these
 * nodes and attributes, so it renders without HTML on screen and in the PDF. The form's fields (what is
 * validated, prefilled and stored) are extracted from it, so the rest of the forms engine works unchanged.
 * Pure and client-safe.
 */

// ── Types ───────────────────────────────────────────────────────────────────

export type DocMarkType = 'bold' | 'italic' | 'underline'
export type DocAlign = 'left' | 'center' | 'right' | 'justify'

export interface DocText {
  type: 'text'
  text: string
  marks?: Array<{ type: DocMarkType }>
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
  attrs?: { textAlign?: DocAlign }
  content?: DocInline[]
}

export interface DocHeading {
  type: 'heading'
  attrs: { level: 1 | 2 | 3; textAlign?: DocAlign }
  content?: DocInline[]
}

export interface DocListItem {
  type: 'listItem'
  content: Array<DocParagraph | DocList>
}

export interface DocList {
  type: 'bulletList' | 'orderedList'
  attrs?: { start?: number }
  content: DocListItem[]
}

export interface DocTableCell {
  type: 'tableCell' | 'tableHeader'
  attrs?: { colspan?: number; colwidth?: number[] }
  content: Array<DocParagraph | DocList>
}

export interface DocTableRow {
  type: 'tableRow'
  content: DocTableCell[]
}

export interface DocTable {
  type: 'table'
  content: DocTableRow[]
}

export interface DocImage {
  type: 'image'
  /** `width`: percent of the line (10–100). */
  attrs: { src: string; alt?: string; width?: number }
}

export interface DocLongText {
  type: 'longText'
  attrs: FieldCommon & { lines?: number; prefill?: PrefillBinding }
}

export interface DocAcknowledgement {
  type: 'acknowledgement'
  attrs: FieldCommon & { statement: string }
}

export interface DocSignatureBlock {
  type: 'signatureBlock'
  /** Fields: `key` (signature), `key_name` (printed name) and `key_date` when asked for. */
  attrs: FieldCommon & { withName: boolean; withDate: boolean; caption?: string }
}

export interface DocRepeatingTable {
  type: 'repeatingTable'
  attrs: FieldCommon & {
    columns: Array<{ label: string; type: 'text' | 'number'; required?: boolean }>
    maxRows: number
    /** Rows printed on the PDF (empty rows are lines to fill by hand). */
    pdfRows: number
  }
}

export interface DocNotice {
  type: 'notice'
  content: DocTextBlock[]
}

export interface DocColumn {
  type: 'column'
  content: DocFlowBlock[]
}

export interface DocColumns {
  type: 'columns'
  content: [DocColumn, DocColumn]
}

export interface DocHorizontalRule {
  type: 'horizontalRule'
}

export interface DocPageBreak {
  type: 'pageBreak'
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
export function parseFormDocument(value: unknown, options: DocumentParseOptions = {}): DocumentParseResult {
  if (!isObject(value) || value.type !== 'doc') return { ok: false, error: 'The document is not valid.' }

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
    const marks: Array<{ type: DocMarkType }> = []
    for (const mark of raw) {
      if (isObject(mark) && (mark.type === 'bold' || mark.type === 'italic' || mark.type === 'underline') && !marks.some((m) => m.type === mark.type)) {
        marks.push({ type: mark.type })
      }
    }
    return marks.length ? marks : undefined
  }

  function inlineField(attrs: Record<string, unknown>): DocField {
    const kind = (INLINE_FIELD_KINDS as readonly string[]).includes(attrs.kind as string) ? (attrs.kind as InlineFieldKind) : 'text'
    const base = common(attrs)
    claim(base.key, base.label)
    const field: InlineFieldAttrs = { ...base, kind }
    // Medium is the default width (left out, so documents compare equal after a trip through the editor)
    if (attrs.size === 'short' || attrs.size === 'long') field.size = attrs.size
    const prefill = prefillOf(attrs.prefill)
    if (prefill && base.filledBy !== 'staff') field.prefill = prefill
    if (kind === 'text' && (attrs.format === 'email' || attrs.format === 'phone')) field.format = attrs.format
    if (kind === 'number') {
      if (attrs.integer === true) field.integer = true
      if (typeof attrs.min === 'number' && Number.isFinite(attrs.min)) field.min = attrs.min
      if (typeof attrs.max === 'number' && Number.isFinite(attrs.max)) field.max = attrs.max
    }
    if (kind === 'select') {
      const options = Array.isArray(attrs.options) ? attrs.options.map((option) => text(option, 120)).filter(Boolean).slice(0, SCHEMA_LIMITS.options) : []
      if (options.length === 0) throw new DocumentError(`Add the choices of "${base.label}".`)
      field.options = options
    }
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

  function alignOf(attrs: unknown): DocAlign | undefined {
    const value = isObject(attrs) ? attrs.textAlign : undefined
    return typeof value === 'string' && ALIGNS.has(value) && value !== 'left' ? (value as DocAlign) : undefined
  }

  function paragraph(node: Record<string, unknown>, depth: number): DocParagraph {
    const content = inline(node.content, depth + 1)
    const textAlign = alignOf(node.attrs)
    return { type: 'paragraph', ...(textAlign ? { attrs: { textAlign } } : {}), ...(content.length ? { content } : {}) }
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
        const textAlign = alignOf(node.attrs)
        const content = inline(node.content, depth + 1)
        out.push({ type: 'heading', attrs: { level: level as 1 | 2 | 3, ...(textAlign ? { textAlign } : {}) }, ...(content.length ? { content } : {}) })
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
    const rows: DocTableRow[] = []
    for (const row of Array.isArray(node.content) ? node.content : []) {
      if (!isObject(row) || row.type !== 'tableRow') continue
      count()
      const cells: DocTableCell[] = []
      for (const cell of Array.isArray(row.content) ? row.content : []) {
        if (!isObject(cell) || (cell.type !== 'tableCell' && cell.type !== 'tableHeader')) continue
        count()
        const attrs = isObject(cell.attrs) ? cell.attrs : {}
        const colspan = Number.isInteger(attrs.colspan) ? Math.min(DOCUMENT_LIMITS.colspan, Math.max(1, attrs.colspan as number)) : 1
        const colwidth = Array.isArray(attrs.colwidth)
          ? attrs.colwidth.filter((width): width is number => typeof width === 'number' && Number.isFinite(width) && width > 0).map((width) => Math.min(2000, Math.round(width)))
          : []
        // Rows spanning several lines are not kept: each row is laid out on its own (rowspan → 1)
        cells.push({
          type: cell.type,
          ...(colspan > 1 || colwidth.length ? { attrs: { ...(colspan > 1 ? { colspan } : {}), ...(colwidth.length ? { colwidth } : {}) } } : {}),
          content: cellContent(cell.content, depth + 2),
        })
      }
      if (cells.length) rows.push({ type: 'tableRow', content: cells })
    }
    if (!rows.length) return null
    if (rows.length > DOCUMENT_LIMITS.tableRows) throw new DocumentError(`A table can have at most ${DOCUMENT_LIMITS.tableRows} rows.`)
    const width = (row: DocTableRow) => row.content.reduce((sum, cell) => sum + (cell.attrs?.colspan ?? 1), 0)
    const columns = Math.max(...rows.map(width))
    if (columns > DOCUMENT_LIMITS.tableColumns) throw new DocumentError(`A table can have at most ${DOCUMENT_LIMITS.tableColumns} columns.`)
    // Every row spans the same number of columns
    for (const row of rows) for (let missing = columns - width(row); missing > 0; missing--) row.content.push({ type: 'tableCell', content: [{ type: 'paragraph' }] })
    return { type: 'table', content: rows }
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
        return { type: 'image', attrs: { src, ...(alt ? { alt } : {}), ...(width && width !== 100 ? { width } : {}) } }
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

  function blocks(raw: unknown): DocBlock[] {
    if (!Array.isArray(raw)) return []
    const out: DocBlock[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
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
    }
    return out
  }

  try {
    const content = blocks(value.content)
    // The editor always leaves an empty paragraph at the end
    while (content.length && content[content.length - 1].type === 'paragraph' && !(content[content.length - 1] as DocParagraph).content) content.pop()
    const document: FormDocument = { type: 'doc', content }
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

/** The fields of a document, in reading order: what is validated, prefilled and stored (D38). */
export function extractDocumentFields(document: FormDocument): FormField[] {
  const fields: FormField[] = []
  const tokens = new Set<string>()
  walkDocument(document, (node) => {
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
        const { lines, prefill, ...base } = node.attrs
        fields.push({ ...base, type: 'textarea', maxLength: 4000, lines: lines ?? 3, ...(prefill ? { prefill } : {}) })
        break
      }
      case 'acknowledgement':
        fields.push({ ...node.attrs, type: 'checkbox' })
        break
      case 'signatureBlock': {
        const { withName, withDate, caption: _caption, ...base } = node.attrs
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
        const { columns, maxRows, pdfRows, ...base } = node.attrs
        fields.push({
          ...base,
          type: 'table',
          columns: columns.map((column, index) => ({ key: `c${index + 1}`, label: column.label, type: column.type, ...(column.required ? { required: true } : {}) })),
          maxRows,
          pdfRows,
        })
        break
      }
    }
  })
  return fields
}

/** Keys in use (fields, signature parts, tokens), for the editor's new-key and paste handling. */
export function documentKeys(document: { content?: unknown }) {
  const keys = new Set<string>()
  const visit = (node: unknown) => {
    if (!isObject(node)) return
    const attrs = isObject(node.attrs) ? node.attrs : {}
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
  return { type: 'doc', content }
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
