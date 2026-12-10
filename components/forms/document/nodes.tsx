'use client'

import { useRef, useState } from 'react'
import { Extension, Node, mergeAttributes, type Editor } from '@tiptap/react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyleKit } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Table, TableCell, TableHeader, TableRow, TableView } from '@tiptap/extension-table'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import Image from '@tiptap/extension-image'
import { TableMap } from '@tiptap/pm/tables'
import { CalendarDays, CheckSquare, Clock, Hash, ListChecks, PenLine, Rows3, ScissorsLineDashed, TextCursorInput, ToggleLeft } from 'lucide-react'
import { PREFILL_LABELS } from '@/lib/forms/builder'
import { BLOCK_ID_PATTERN, INLINE_FIELD_LABELS, SIGNATURE_KEY_MAX, nextDocumentKey, pricingColumns, pricingOptionsOf, type DocTable, type InlineFieldKind } from '@/lib/forms/document'
import { BLOCK_AFTER, INDENT_MAX, INDENT_STEP, LINE_HEIGHT_LIMITS, SPACING_MAX, normalizeColor, pt } from '@/lib/forms/document-style'
import { ITEM_ID_PATTERN, formatCentavos, formatQty, isPricingRole, nextItemId, pricingTotals } from '@/lib/forms/pricing'
import { KEY_PATTERN, type PrefillBinding } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'

/**
 * The Tiptap nodes of the document form editor (D38). Their JSON is what lib/forms/document.ts whitelists. Field
 * nodes keep all their attributes as JSON in the HTML too, so copy and paste inside the editor keeps them (keys are
 * renumbered when a copy would repeat one: UniqueFieldKeys); top-level blocks carry an id (free fields are pinned to
 * it: BlockIds). Block fields are drawn at the size they print (lib/forms/document-style.ts), so the page matches.
 */

/** Attributes stored only in the JSON (and in one `data-*` attribute for the clipboard). */
function jsonAttributes(defaults: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(defaults).map(([name, value]) => [name, { default: value, rendered: false }]))
}

function jsonParse(element: HTMLElement, attribute: string) {
  try {
    const value = JSON.parse(element.getAttribute(attribute) ?? '{}')
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : false
  } catch {
    return false
  }
}

interface PaperSettings {
  /** The zoom, for node views that resize things by dragging. */
  scale: number
}

/** The editor's paper settings, shared with the node views. */
export const PaperStorage = Extension.create({
  name: 'paper',
  addStorage(): PaperSettings {
    return { scale: 1 }
  },
})

export function paperSettings(editor: Editor) {
  return (editor.storage as unknown as { paper?: PaperSettings }).paper ?? null
}

export function paperScale(editor: Editor) {
  const scale = paperSettings(editor)?.scale
  return scale && scale > 0 ? scale : 1
}

// ── The document: page layout and free fields ──────────────────────────────

/** The top node, carrying the page layout (`layout`) and the free fields (`floating`) as attributes. */
export const FormDocumentNode = Node.create({
  name: 'doc',
  topNode: true,
  content: 'block+',
  addAttributes() {
    return { layout: { default: null, rendered: false }, floating: { default: [], rendered: false } }
  },
})

// ── Fields in the line ──────────────────────────────────────────────────────

const FIELD_DEFAULTS = {
  key: '',
  kind: 'text',
  label: 'Field',
  required: false,
  filledBy: 'tenant',
  prefill: null,
  size: 'medium',
  format: null,
  options: null,
  min: null,
  max: null,
  integer: false,
  help: null,
  requiredIf: null,
}

export const KIND_ICONS: Record<InlineFieldKind, typeof TextCursorInput> = {
  text: TextCursorInput,
  number: Hash,
  date: CalendarDays,
  time: Clock,
  datetime: CalendarDays,
  select: ListChecks,
  yes_no: ToggleLeft,
}

const CHIP = 'inline-flex max-w-[16rem] cursor-pointer items-center gap-1 rounded-md border px-1.5 align-baseline text-[0.85em] font-medium leading-[1.4]'

function FieldChip({ node, selected }: ReactNodeViewProps) {
  const kind = (node.attrs.kind as InlineFieldKind) in KIND_ICONS ? (node.attrs.kind as InlineFieldKind) : 'text'
  const Icon = KIND_ICONS[kind]
  const staff = node.attrs.filledBy === 'staff'
  return (
    <NodeViewWrapper
      as="span"
      className={cn(CHIP, staff ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-green-300 bg-green-50 text-green-800', selected && 'ring-2 ring-green-500')}
      style={{ fontFamily: "'Arimo', Arial, sans-serif" }}
      title={`${INLINE_FIELD_LABELS[kind]}${node.attrs.required ? ', required' : ''}${staff ? ', filled by the property' : ''}`}
      data-drag-handle
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{String(node.attrs.label || 'Field')}</span>
      {node.attrs.required ? <span className="text-red-600">*</span> : null}
    </NodeViewWrapper>
  )
}

export const FieldNode = Node.create({
  name: 'field',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => jsonAttributes(FIELD_DEFAULTS),
  parseHTML: () => [{ tag: 'span[data-form-field]', getAttrs: (element) => jsonParse(element as HTMLElement, 'data-form-field') }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-form-field': JSON.stringify(node.attrs) }), String(node.attrs.label ?? '')],
  renderText: ({ node }) => `[${String(node.attrs.label ?? 'Field')}]`,
  addNodeView: () => ReactNodeViewRenderer(FieldChip),
})

function TokenChip({ node, selected }: ReactNodeViewProps) {
  const label = PREFILL_LABELS[node.attrs.binding as PrefillBinding] ?? String(node.attrs.binding)
  return (
    <NodeViewWrapper as="span" className={cn(CHIP, 'border-violet-300 bg-violet-50 text-violet-800', selected && 'ring-2 ring-violet-500')} title="Filled in automatically">
      {`{${label}}`}
    </NodeViewWrapper>
  )
}

export const TokenNode = Node.create({
  name: 'token',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => jsonAttributes({ binding: 'company.name' }),
  parseHTML: () => [{ tag: 'span[data-form-token]', getAttrs: (element) => ({ binding: (element as HTMLElement).getAttribute('data-form-token') }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-form-token': String(node.attrs.binding) }), `{${String(node.attrs.binding)}}`],
  renderText: ({ node }) => `{${String(node.attrs.binding)}}`,
  addNodeView: () => ReactNodeViewRenderer(TokenChip),
})

function ControlNoChip({ selected }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper as="span" className={cn(CHIP, 'border-red-200 bg-red-50 text-red-700', selected && 'ring-2 ring-red-400')} title="The form's control number">
      No. 0000
    </NodeViewWrapper>
  )
}

export const ControlNoNode = Node.create({
  name: 'controlNo',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML: () => [{ tag: 'span[data-form-control-no]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-form-control-no': '' }), 'No.'],
  renderText: () => '[Control no.]',
  addNodeView: () => ReactNodeViewRenderer(ControlNoChip),
})

// ── Block fields (drawn at their printed size) ─────────────────────────────

const LINE_COLOR = '#111827'
const PRINT_FONT = "'Arimo', Arial, Helvetica, sans-serif"

/**
 * A block field as printed, with a tinted outline and a small badge; the outline and badge take no room, so the
 * block is as tall as on paper.
 */
function BlockFrame({
  selected,
  staff,
  children,
  icon: Icon,
  title,
  style,
}: {
  selected: boolean
  staff?: boolean
  children: React.ReactNode
  icon: typeof PenLine
  title: string
  style?: React.CSSProperties
}) {
  return (
    <NodeViewWrapper
      className={cn('relative cursor-pointer rounded-sm outline outline-1 outline-offset-2', staff ? 'bg-sky-50/40 outline-sky-300' : 'bg-green-50/40 outline-green-300', selected && 'outline-2 outline-green-600')}
      style={{ fontFamily: PRINT_FONT, ...style }}
      data-drag-handle
    >
      <span
        className={cn('pointer-events-none absolute -top-2.5 right-0 z-10 inline-flex select-none items-center gap-1 rounded px-1 text-[10px] font-semibold leading-4', staff ? 'bg-sky-100 text-sky-800' : 'bg-green-100 text-green-800')}
        contentEditable={false}
      >
        <Icon className="h-3 w-3" aria-hidden="true" /> {title}
        {staff && <span className="font-normal">· property</span>}
      </span>
      <div contentEditable={false}>{children}</div>
    </NodeViewWrapper>
  )
}

function LongTextView({ node, selected }: ReactNodeViewProps) {
  const lines = Math.min(12, Math.max(2, Number(node.attrs.lines) || 3))
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={TextCursorInput} title="Long text" style={{ marginBottom: pt(BLOCK_AFTER) }}>
      <p style={{ fontSize: pt(8.5), fontWeight: 700, lineHeight: 1.2, margin: 0 }}>
        {String(node.attrs.label)}
        {node.attrs.required ? <span className="text-red-600"> *</span> : null}
      </p>
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} style={{ height: pt(15), borderBottom: `0.75pt solid ${LINE_COLOR}` }} />
      ))}
    </BlockFrame>
  )
}

function AcknowledgementView({ node, selected }: ReactNodeViewProps) {
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={CheckSquare} title={`Acknowledgement${node.attrs.required ? ' *' : ''}`} style={{ marginBottom: pt(BLOCK_AFTER) }}>
      <div className="flex" style={{ fontFamily: 'var(--doc-font)', fontSize: 'var(--doc-size)', lineHeight: 'var(--doc-line)' }}>
        <span className="shrink-0" style={{ width: pt(9), height: pt(9), border: `0.75pt solid ${LINE_COLOR}`, marginRight: pt(5), marginTop: pt(1) }} aria-hidden="true" />
        <span className="whitespace-pre-line">{String(node.attrs.statement || node.attrs.label)}</span>
      </div>
    </BlockFrame>
  )
}

function SignatureView({ node, selected }: ReactNodeViewProps) {
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={PenLine} title={`Signature${node.attrs.required ? ' *' : ''}`} style={{ marginTop: pt(10), marginBottom: pt(10) }}>
      <div className="flex items-end">
        <div style={{ width: '50%' }}>
          <p style={{ fontSize: pt(9), fontWeight: 700, margin: `0 0 ${pt(2)}` }}>{String(node.attrs.label)}</p>
          <div style={{ height: pt(30) }} />
          <div style={{ minHeight: pt(13), borderBottom: `0.75pt solid ${LINE_COLOR}` }} />
          <p className="text-center" style={{ fontSize: pt(7.5), color: '#333333', margin: `${pt(1.5)} 0 0` }}>
            {String(node.attrs.caption || (node.attrs.withName ? 'Signature over Printed Name' : 'Signature'))}
          </p>
        </div>
        {node.attrs.withDate ? (
          <div style={{ width: '25%', marginLeft: pt(24) }}>
            <div style={{ minHeight: pt(13), borderBottom: `0.75pt solid ${LINE_COLOR}` }} />
            <p className="text-center" style={{ fontSize: pt(7.5), color: '#333333', margin: `${pt(1.5)} 0 0` }}>
              Date
            </p>
          </div>
        ) : null}
      </div>
    </BlockFrame>
  )
}

function RepeatingTableView({ node, selected }: ReactNodeViewProps) {
  const columns = Array.isArray(node.attrs.columns) ? (node.attrs.columns as Array<{ label?: string }>) : []
  const rows = Math.min(50, Math.max(1, Number(node.attrs.pdfRows) || 5))
  const cell: React.CSSProperties = { border: `0.75pt solid ${LINE_COLOR}`, padding: `${pt(3)} ${pt(4)}`, fontSize: pt(9), height: pt(18) }
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={Rows3} title={`Repeating table · up to ${String(node.attrs.maxRows)} rows${node.attrs.required ? ' *' : ''}`} style={{ marginBottom: pt(BLOCK_AFTER) }}>
      <p style={{ fontSize: pt(8.5), fontWeight: 700, margin: 0 }}>{String(node.attrs.label)}</p>
      <table className="w-full border-collapse" style={{ marginTop: pt(3), tableLayout: 'fixed' }}>
        <thead>
          <tr>
            <th style={{ ...cell, width: pt(24), fontWeight: 700 }}>#</th>
            {columns.map((column, index) => (
              <th key={index} style={{ ...cell, fontWeight: 700, textAlign: 'center' }}>
                {column.label || `Column ${index + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row}>
              <td style={cell} />
              {columns.map((_, index) => (
                <td key={index} style={cell} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </BlockFrame>
  )
}



function blockField(name: string, defaults: Record<string, unknown>, view: React.ComponentType<ReactNodeViewProps>) {
  const attribute = `data-form-${name.toLowerCase()}`
  return Node.create({
    name,
    group: 'block',
    atom: true,
    selectable: true,
    draggable: true,
    addAttributes: () => jsonAttributes(defaults),
    parseHTML: () => [{ tag: `div[${attribute}]`, getAttrs: (element) => jsonParse(element as HTMLElement, attribute) }],
    renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { [attribute]: JSON.stringify(node.attrs) }), String(node.attrs.label ?? '')],
    renderText: ({ node }) => `[${String(node.attrs.label ?? name)}]`,
    addNodeView: () => ReactNodeViewRenderer(view),
  })
}

const COMMON_DEFAULTS = { key: '', label: 'Field', required: false, filledBy: 'tenant', help: null, requiredIf: null }

export const LongTextNode = blockField('longText', { ...COMMON_DEFAULTS, label: 'Details', lines: 3, prefill: null }, LongTextView)
export const AcknowledgementNode = blockField('acknowledgement', { ...COMMON_DEFAULTS, label: 'Acknowledgement', statement: 'I have read and agree to the rules.' }, AcknowledgementView)
export const SignatureBlockNode = blockField('signatureBlock', { ...COMMON_DEFAULTS, label: 'Signature', withName: true, withDate: true, caption: null }, SignatureView)
export const RepeatingTableNode = blockField(
  'repeatingTable',
  { ...COMMON_DEFAULTS, label: 'Items', columns: [{ label: 'Description', type: 'text', required: true }, { label: 'Quantity', type: 'number' }], maxRows: 10, pdfRows: 5 },
  RepeatingTableView
)

function PageBreakView({ selected }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper className={cn('my-2 flex cursor-pointer select-none items-center gap-3 text-[10px] font-medium uppercase tracking-wide text-gray-400', selected && 'text-green-700')} data-drag-handle>
      <span className="h-px flex-1 border-t border-dashed border-current" />
      <ScissorsLineDashed className="h-3.5 w-3.5" aria-hidden="true" /> Page break
      <span className="h-px flex-1 border-t border-dashed border-current" />
    </NodeViewWrapper>
  )
}

export const PageBreakNode = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML: () => [{ tag: 'div[data-form-page-break]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-form-page-break': '' })],
  addNodeView: () => ReactNodeViewRenderer(PageBreakView),
})

// ── Containers ──────────────────────────────────────────────────────────────

export const NoticeNode = Node.create({
  name: 'notice',
  group: 'block',
  content: '(paragraph | heading | bulletList | orderedList)+',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-form-notice]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-form-notice': '', class: 'doc-notice' }), 0],
})

export const ColumnsNode = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column column',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-form-columns]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-form-columns': '', class: 'doc-columns' }), 0],
})

export const ColumnNode = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-form-column]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-form-column': '', class: 'doc-column' }), 0],
})

// ── Images: width by dragging a corner, alignment ───────────────────────────

const CORNERS = [
  { id: 'top-left', className: '-left-1.5 -top-1.5 cursor-nwse-resize', side: -1 },
  { id: 'top-right', className: '-right-1.5 -top-1.5 cursor-nesw-resize', side: 1 },
  { id: 'bottom-left', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize', side: -1 },
  { id: 'bottom-right', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize', side: 1 },
] as const

/**
 * An image as printed (width in percent of the line, aligned left, centre or right) with four corner handles when
 * selected. Pointer movement is divided by the editor's zoom; a centred image grows on both sides, so its handle
 * moves twice as far.
 */
function ImageView({ node, selected, updateAttributes, editor }: ReactNodeViewProps) {
  const image = useRef<HTMLImageElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const width = dragging ?? (Number(node.attrs.width) || 100)
  const align = node.attrs.align === 'left' || node.attrs.align === 'right' ? (node.attrs.align as 'left' | 'right') : 'center'

  function startResize(event: React.PointerEvent, side: 1 | -1) {
    event.preventDefault()
    event.stopPropagation()
    const element = image.current
    if (!element) return
    const scale = paperScale(editor)
    const line = editor.view.dom.clientWidth || 1
    const startWidth = element.offsetWidth
    const startX = event.clientX
    const factor = align === 'center' ? 2 : 1
    let latest = width
    const move = (moveEvent: PointerEvent) => {
      const next = (startWidth + (side * factor * (moveEvent.clientX - startX)) / scale) / line
      latest = Math.min(100, Math.max(10, Math.round(next * 100)))
      setDragging(latest)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      setDragging(null)
      updateAttributes({ width: latest >= 100 ? null : latest })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  return (
    <NodeViewWrapper className="flex" style={{ justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center', marginBottom: pt(BLOCK_AFTER) }} data-drag-handle>
      <span className="relative block" style={{ width: `${width}%` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={image} src={String(node.attrs.src)} alt={String(node.attrs.alt ?? '')} className={cn('block h-auto w-full', selected && 'outline outline-2 outline-offset-1 outline-green-600')} draggable={false} />
        {selected &&
          CORNERS.map((corner) => (
            <span
              key={corner.id}
              role="presentation"
              className={cn('absolute z-10 h-3 w-3 rounded-sm border-2 border-white bg-green-600 shadow', corner.className)}
              onPointerDown={(event) => startResize(event, corner.side)}
              onMouseDown={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
            />
          ))}
        {dragging !== null && <span className="absolute left-1/2 top-1 -translate-x-1/2 rounded bg-gray-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white">{dragging}%</span>}
      </span>
    </NodeViewWrapper>
  )
}

/** Images with a width (percent of the line) and an alignment. */
export const SizedImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => Number.parseInt((element as HTMLElement).style.width, 10) || null,
        renderHTML: (attributes) => (attributes.width ? { style: `width: ${attributes.width}%` } : {}),
      },
      align: {
        default: null,
        parseHTML: (element) => {
          const value = (element as HTMLElement).getAttribute('data-align')
          return value === 'left' || value === 'right' ? value : null
        },
        renderHTML: (attributes) => (attributes.align ? { 'data-align': attributes.align } : {}),
      },
    }
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView)
  },
}).configure({ inline: false, allowBase64: false })

// ── Tables: borders on/off, cell colour, width and position, row heights ────
// Pricing tables are tables too (D38): `pricing` on the table, column types on the first row's cells (`role`), item
// options on the rows (`item`); every table command works on them. lib/forms/pricing.ts counts the money.

/** A narrower table's width (percent of the line) and position, on the wrapper the table fills. */
function applyTableBox(wrapper: HTMLElement, node: ProseMirrorNode) {
  const width = Number(node.attrs.width)
  const narrow = Number.isFinite(width) && width > 0 && width < 100
  wrapper.style.width = narrow ? `${width}%` : ''
  wrapper.style.marginLeft = narrow && (node.attrs.align === 'center' || node.attrs.align === 'right') ? 'auto' : ''
  wrapper.style.marginRight = narrow && node.attrs.align === 'center' ? 'auto' : ''
}

/** The totals of a pricing table with its starting quantities, as plain DOM under the table (no HTML from text). */
function renderPricingTotals(container: HTMLElement, node: ProseMirrorNode) {
  const table = node.toJSON() as DocTable
  const options = pricingOptionsOf(table)
  const totals = pricingTotals(options, undefined)
  const lines: Array<[string, number, boolean]> = [
    ['Subtotal', totals.subtotal, false],
    ...(options.discount ? ([['Discount', -totals.discount, false]] as Array<[string, number, boolean]>) : []),
    ...(options.tax ? ([[`${options.tax.label} (${formatQty(options.tax.rate)}%)`, totals.tax, false]] as Array<[string, number, boolean]>) : []),
    ['Total', totals.total, true],
  ]
  container.replaceChildren(
    ...lines.map(([label, value, strong]) => {
      const row = document.createElement('div')
      row.className = 'doc-pricing-line'
      if (strong) row.dataset.total = ''
      const name = document.createElement('span')
      name.textContent = label
      const amount = document.createElement('span')
      amount.textContent = formatCentavos(value)
      row.append(name, amount)
      return row
    })
  )
  if (!options.items.length) {
    const note = document.createElement('p')
    note.className = 'doc-pricing-note'
    note.textContent = 'Type a unit price in a row to make it an item.'
    container.append(note)
  }
}

/**
 * Tiptap's table view (column widths, the resize handles) with the table's width and position applied; a pricing
 * table also shows a badge and its totals under it (outside the editable content).
 */
class FormTableView extends TableView {
  totals: HTMLDivElement | null = null

  constructor(node: ProseMirrorNode, cellMinWidth: number, view?: EditorView, HTMLAttributes?: Record<string, unknown>) {
    super(node, cellMinWidth, view, HTMLAttributes)
    applyTableBox(this.dom, node)
    if (node.attrs.pricing) {
      this.dom.classList.add('doc-pricing')
      const badge = document.createElement('span')
      badge.className = 'doc-pricing-badge'
      badge.contentEditable = 'false'
      badge.textContent = `₱ Pricing table${(node.attrs.pricing as { required?: boolean }).required ? ' *' : ''}`
      this.dom.prepend(badge)
      this.totals = document.createElement('div')
      this.totals.className = 'doc-pricing-totals'
      this.totals.contentEditable = 'false'
      this.dom.append(this.totals)
      renderPricingTotals(this.totals, node)
    }
  }

  update(node: ProseMirrorNode) {
    if (!super.update(node)) return false
    applyTableBox(this.dom, node)
    if (this.totals) renderPricingTotals(this.totals, node)
    return true
  }
}

const jsonAttribute = (name: string) => ({
  default: null,
  parseHTML: (element: HTMLElement) => {
    try {
      const value = JSON.parse(element.getAttribute(name) ?? 'null')
      return value && typeof value === 'object' ? value : null
    } catch {
      return null
    }
  },
  renderHTML: (attributes: Record<string, unknown>, key: string) => (attributes[key] ? { [name]: JSON.stringify(attributes[key]) } : {}),
})

export const FormTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      borders: {
        default: null,
        parseHTML: (element) => ((element as HTMLElement).getAttribute('data-borders') === 'none' ? 'none' : null),
        renderHTML: (attributes) => (attributes.borders === 'none' ? { 'data-borders': 'none' } : {}),
      },
      width: {
        default: null,
        parseHTML: (element) => Number.parseInt((element as HTMLElement).getAttribute('data-width') ?? '', 10) || null,
        renderHTML: (attributes) => (attributes.width ? { 'data-width': attributes.width } : {}),
      },
      align: {
        default: null,
        parseHTML: (element) => {
          const value = (element as HTMLElement).getAttribute('data-align')
          return value === 'center' || value === 'right' ? value : null
        },
        renderHTML: (attributes) => (attributes.align ? { 'data-align': attributes.align } : {}),
      },
      // A pricing table's settings (its field: key, label, who fills it…, and the tax line)
      pricing: { ...jsonAttribute('data-pricing'), renderHTML: (attributes) => jsonAttribute('data-pricing').renderHTML(attributes, 'pricing') },
    }
  },
}).configure({ resizable: true, lastColumnResizable: false, View: FormTableView })

/** Rows with a least height (pt), set by dragging the line under the row; a pricing table's rows carry their options. */
export const FormTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      height: {
        default: null,
        parseHTML: (element) => Number.parseFloat((element as HTMLElement).getAttribute('data-height') ?? '') || null,
        renderHTML: (attributes) => (attributes.height ? { 'data-height': attributes.height, style: `height: ${pt(Number(attributes.height))}` } : {}),
      },
      item: { ...jsonAttribute('data-item'), renderHTML: (attributes) => jsonAttribute('data-item').renderHTML(attributes, 'item') },
    }
  },
})

const cellAttributes = {
  background: {
    default: null,
    parseHTML: (element: HTMLElement) => normalizeColor(element.getAttribute('data-background')) ?? normalizeColor(element.style.backgroundColor),
    renderHTML: (attributes: Record<string, unknown>) => (attributes.background ? { 'data-background': attributes.background, style: `background-color: ${String(attributes.background)}` } : {}),
  },
  // The column type of a pricing table (on its first row's cells)
  role: {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const value = element.getAttribute('data-role')
      return isPricingRole(value) ? value : null
    },
    renderHTML: (attributes: Record<string, unknown>) => (attributes.role ? { 'data-role': attributes.role } : {}),
  },
}

export const FormTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes }
  },
})

export const FormTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes }
  },
})

/**
 * A transaction keeping the pricing tables right, or null when they are: every row under the first has its own item
 * id (new and pasted rows get the next free one) and the cells of the Amount column show the counted amount (they
 * are not typed: the server clears them and counts again).
 */
export function fixPricingTables(state: EditorState): Transaction | null {
  const tr = state.tr
  const tables: number[] = []
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'table') return true
    if (node.attrs.pricing) tables.push(pos)
    return false
  })
  if (!tables.length) return null

  // Item ids (attribute changes only: positions stay)
  for (const pos of tables) {
    const table = state.doc.nodeAt(pos)
    if (!table) continue
    const taken = new Set<string>()
    const missing: Array<{ offset: number; row: ProseMirrorNode }> = []
    table.forEach((row, offset, index) => {
      const item = row.attrs.item as { id?: unknown } | null
      if (index === 0) {
        if (item) tr.setNodeMarkup(pos + 1 + offset, undefined, { ...row.attrs, item: null })
        return
      }
      if (item && typeof item.id === 'string' && ITEM_ID_PATTERN.test(item.id) && !taken.has(item.id)) taken.add(item.id)
      else missing.push({ offset, row })
    })
    for (const { offset, row } of missing) {
      const id = nextItemId(taken)
      taken.add(id)
      tr.setNodeMarkup(pos + 1 + offset, undefined, { ...row.attrs, item: { ...((row.attrs.item as object | null) ?? {}), id } })
    }
  }

  // Amounts (every item counted as included, so optional items show theirs too)
  const replacements: Array<{ from: number; to: number; node: ProseMirrorNode }> = []
  for (const pos of tables) {
    const table = tr.doc.nodeAt(pos)
    if (!table) continue
    const json = table.toJSON() as DocTable
    const amountCol = pricingColumns(json).amount
    if (amountCol === undefined) continue
    const options = pricingOptionsOf(json)
    const all = options.items.map((item) => ({ item: item.id, include: 'yes' }))
    const lines = new Map(pricingTotals(options, all).lines.map((line) => [line.item.id, line]))
    const map = TableMap.get(table)
    for (let row = 1; row < map.height; row++) {
      const rel = map.map[row * map.width + amountCol]
      const rect = map.findCell(rel)
      if (rect.top !== row || rect.left !== amountCol) continue
      const cell = table.nodeAt(rel)
      if (!cell) continue
      const id = (table.child(row).attrs.item as { id?: string } | null)?.id
      const line = id ? lines.get(id) : undefined
      const text = line ? formatCentavos(line.net) : ''
      const first = cell.firstChild
      const attrs = first?.type.name === 'paragraph' ? { ...first.attrs, textAlign: first.attrs.textAlign ?? 'right' } : { textAlign: 'right' }
      if (cell.textContent === text && cell.childCount === 1 && first?.attrs.textAlign === attrs.textAlign) continue
      const paragraph = state.schema.nodes.paragraph.create(attrs, text ? state.schema.text(text) : null)
      const start = pos + 1 + rel
      replacements.push({ from: start + 1, to: start + cell.nodeSize - 1, node: paragraph })
    }
  }
  for (const { from, to, node } of replacements.sort((a, b) => b.from - a.from)) tr.replaceWith(from, to, node)

  return tr.docChanged ? tr : null
}

/** Keeps pricing tables' item ids unique and their amounts counted as the table changes. */
export const PricingTables = Extension.create({
  name: 'pricingTables',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('pricingTables'),
        appendTransaction(transactions, _oldState, state) {
          return transactions.some((transaction) => transaction.docChanged) ? fixPricingTables(state) : null
        },
      }),
    ]
  },
})

// ── Paragraph formatting ────────────────────────────────────────────────────

const FORMATTED = ['paragraph', 'heading']

function ptFromCss(value: string) {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*(pt|px)\s*$/i.exec(value)
  if (!match) return null
  const points = match[2].toLowerCase() === 'px' ? Number(match[1]) * 0.75 : Number(match[1])
  return Number.isFinite(points) ? Math.min(SPACING_MAX, Math.max(0, Math.round(points * 2) / 2)) : null
}

/** Line spacing, space before/after (pt) and indent steps on paragraphs and headings. */
export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',
  addGlobalAttributes() {
    return [
      {
        types: FORMATTED,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => {
              const value = Number.parseFloat(element.style.lineHeight)
              return Number.isFinite(value) && value >= LINE_HEIGHT_LIMITS.min && value <= LINE_HEIGHT_LIMITS.max && !/px|pt|%/.test(element.style.lineHeight) ? value : null
            },
            renderHTML: (attributes) => (attributes.lineHeight ? { style: `line-height: ${attributes.lineHeight}` } : {}),
          },
          spaceBefore: {
            default: null,
            parseHTML: (element) => (element.style.marginTop ? ptFromCss(element.style.marginTop) : null),
            renderHTML: (attributes) => (typeof attributes.spaceBefore === 'number' ? { style: `margin-top: ${attributes.spaceBefore}pt` } : {}),
          },
          spaceAfter: {
            default: null,
            parseHTML: (element) => (element.style.marginBottom ? ptFromCss(element.style.marginBottom) : null),
            renderHTML: (attributes) => (typeof attributes.spaceAfter === 'number' ? { style: `margin-bottom: ${attributes.spaceAfter}pt` } : {}),
          },
          indent: {
            default: null,
            parseHTML: (element) => {
              const value = Number.parseInt(element.getAttribute('data-indent') ?? '', 10)
              return Number.isInteger(value) && value > 0 ? Math.min(INDENT_MAX, value) : null
            },
            renderHTML: (attributes) => (attributes.indent ? { 'data-indent': String(attributes.indent), style: `margin-left: ${Number(attributes.indent) * INDENT_STEP}pt` } : {}),
          },
        },
      },
    ]
  },
  addKeyboardShortcuts() {
    const shift = (delta: number) => () => {
      // Tab keeps its meaning in tables (next cell) and lists (nest the item)
      if (this.editor.isActive('table') || this.editor.isActive('listItem')) return false
      return shiftIndent(this.editor, delta)
    }
    return { Tab: shift(1), 'Shift-Tab': shift(-1) }
  },
})

/** Sets formatting on the paragraphs and headings of the selection (null clears it). */
export function setBlockFormat(editor: Editor, patch: Partial<Record<'lineHeight' | 'spaceBefore' | 'spaceAfter' | 'indent', number | null>>) {
  const { state } = editor
  const { from, to } = state.selection
  const tr = state.tr
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (FORMATTED.includes(node.type.name)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch })
  })
  if (!tr.docChanged) return false
  editor.view.dispatch(tr)
  return true
}

/** Indents (1) or outdents (−1) the paragraphs and headings of the selection. */
export function shiftIndent(editor: Editor, delta: number) {
  const { state } = editor
  const { from, to } = state.selection
  const tr = state.tr
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (!FORMATTED.includes(node.type.name)) return
    const next = Math.min(INDENT_MAX, Math.max(0, (Number(node.attrs.indent) || 0) + delta))
    if (next !== (Number(node.attrs.indent) || 0)) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next || null })
  })
  if (!tr.docChanged) return false
  editor.view.dispatch(tr)
  return true
}

// ── Unique keys ─────────────────────────────────────────────────────────────

export const KEYED_NODES = new Set(['field', 'longText', 'acknowledgement', 'signatureBlock', 'repeatingTable'])

function partsOf(type: string, key: string) {
  return type === 'signatureBlock' ? [key, `${key}_name`, `${key}_date`] : [key]
}

/** Keys of the document's free fields (they keep theirs; a field in the text that repeats one is renumbered). */
function floatingKeys(state: EditorState) {
  const floating = state.doc.attrs.floating
  return new Set<string>(Array.isArray(floating) ? floating.map((item: { attrs?: { key?: unknown } }) => item?.attrs?.key).filter((key): key is string => typeof key === 'string' && Boolean(key)) : [])
}

/**
 * A transaction giving every field a valid key no other field uses (a pasted or duplicated field gets the next free
 * key), or null when all keys are fine. Signature blocks reserve their _name and _date keys; free fields keep theirs.
 */
/** The key of a field node, or of a pricing table (in its settings); null for anything else. */
function fieldKeyOf(node: ProseMirrorNode): string | null {
  if (KEYED_NODES.has(node.type.name)) return typeof node.attrs.key === 'string' ? node.attrs.key : ''
  const pricing = node.type.name === 'table' ? (node.attrs.pricing as { key?: unknown } | null) : null
  return pricing ? (typeof pricing.key === 'string' ? pricing.key : '') : null
}

function withFieldKey(node: ProseMirrorNode, key: string) {
  return node.type.name === 'table' ? { ...node.attrs, pricing: { ...(node.attrs.pricing as object), key } } : { ...node.attrs, key }
}

export function fixFieldKeys(state: EditorState): Transaction | null {
  const reserved = floatingKeys(state)
  const all = new Set<string>(reserved)
  state.doc.descendants((node) => {
    const key = fieldKeyOf(node)
    if (key) partsOf(node.type.name, key).forEach((part) => all.add(part))
  })
  const taken = new Set<string>(reserved)
  const tr = state.tr
  let changed = false
  state.doc.descendants((node, pos) => {
    let key = fieldKeyOf(node)
    if (key === null) return
    const invalid = !KEY_PATTERN.test(key) || key.startsWith('t_') || (node.type.name === 'signatureBlock' && key.length > SIGNATURE_KEY_MAX)
    if (invalid || partsOf(node.type.name, key).some((part) => taken.has(part))) {
      key = nextDocumentKey(new Set([...all, ...taken]))
      partsOf('signatureBlock', key).forEach((part) => all.add(part))
      tr.setNodeMarkup(pos, undefined, withFieldKey(node, key))
      changed = true
    }
    partsOf(node.type.name, key).forEach((part) => taken.add(part))
  })
  return changed ? tr : null
}

/** Keeps field keys unique as the document changes (paste, duplicate, undo). */
export const UniqueFieldKeys = Extension.create({
  name: 'uniqueFieldKeys',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('uniqueFieldKeys'),
        appendTransaction(transactions, _oldState, state) {
          return transactions.some((transaction) => transaction.docChanged) ? fixFieldKeys(state) : null
        },
      }),
    ]
  },
})

// ── Block ids ───────────────────────────────────────────────────────────────

/** Block types that can sit at the top level of the document (and carry an id there). */
export const TOP_LEVEL_TYPES = [
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'table',
  'image',
  'longText',
  'acknowledgement',
  'signatureBlock',
  'repeatingTable',
  'notice',
  'horizontalRule',
  'pageBreak',
  'columns',
]

/** A new block id no other block uses. */
export function newBlockId(taken: Set<string>) {
  let id = ''
  while (!id || taken.has(id) || !BLOCK_ID_PATTERN.test(id)) id = `b${Math.random().toString(36).slice(2, 9)}`
  return id
}

/**
 * A transaction giving every top-level block a unique id (new, split, pasted or duplicated blocks get a fresh one)
 * and clearing ids on nested blocks, or null when all ids are fine.
 */
export function fixBlockIds(state: EditorState): Transaction | null {
  const taken = new Set<string>()
  const tr = state.tr
  let changed = false
  state.doc.forEach((node, offset) => {
    if (!('id' in node.attrs)) return
    let id = node.attrs.id
    if (typeof id !== 'string' || !BLOCK_ID_PATTERN.test(id) || taken.has(id)) {
      id = newBlockId(taken)
      tr.setNodeMarkup(offset, undefined, { ...node.attrs, id })
      changed = true
    }
    taken.add(id)
  })
  state.doc.forEach((node, offset) => {
    node.descendants((child, pos) => {
      if (child.attrs.id) {
        tr.setNodeMarkup(offset + 1 + pos, undefined, { ...child.attrs, id: null })
        changed = true
      }
    })
  })
  return changed ? tr : null
}

/** Ids on top-level blocks (free fields are pinned to them), kept unique as the document changes. */
export const BlockIds = Extension.create({
  name: 'blockIds',
  addGlobalAttributes() {
    return [
      {
        types: TOP_LEVEL_TYPES,
        attributes: {
          id: {
            default: null,
            keepOnSplit: false,
            parseHTML: (element) => element.getAttribute('data-block-id'),
            renderHTML: (attributes) => (attributes.id ? { 'data-block-id': attributes.id } : {}),
          },
        },
      },
    ]
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blockIds'),
        appendTransaction(transactions, _oldState, state) {
          return transactions.some((transaction) => transaction.docChanged) ? fixBlockIds(state) : null
        },
      }),
    ]
  },
})

/** Everything the document form editor understands (shared by the editor and the schema tests). */
export function documentEditorExtensions() {
  return [
    FormDocumentNode,
    StarterKit.configure({ document: false, heading: { levels: [1, 2, 3] }, blockquote: false, code: false, codeBlock: false, link: false }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyleKit.configure({ backgroundColor: false, lineHeight: false }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    ParagraphFormat,
    FormTable,
    FormTableRow,
    FormTableHeader,
    FormTableCell,
    SizedImage,
    FieldNode,
    TokenNode,
    ControlNoNode,
    LongTextNode,
    AcknowledgementNode,
    SignatureBlockNode,
    RepeatingTableNode,
    PageBreakNode,
    NoticeNode,
    ColumnsNode,
    ColumnNode,
    UniqueFieldKeys,
    PricingTables,
    BlockIds,
    PaperStorage,
  ]
}
