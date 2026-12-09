'use client'

import { Extension, Node, mergeAttributes } from '@tiptap/react'
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import StarterKit from '@tiptap/starter-kit'
import TextAlign from '@tiptap/extension-text-align'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import { CalendarDays, CheckSquare, Clock, Hash, ListChecks, PenLine, Rows3, ScissorsLineDashed, TextCursorInput, ToggleLeft } from 'lucide-react'
import { PREFILL_LABELS } from '@/lib/forms/builder'
import { INLINE_FIELD_LABELS, SIGNATURE_KEY_MAX, nextDocumentKey, type InlineFieldKind } from '@/lib/forms/document'
import { KEY_PATTERN, type PrefillBinding } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'

/**
 * The Tiptap nodes of the document form editor (D38). Their JSON is what lib/forms/document.ts whitelists. Field
 * nodes keep all their attributes as JSON in the HTML too, so copy and paste inside the editor keeps them (keys are
 * renumbered when a copy would repeat one: UniqueFieldKeys).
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

const KIND_ICONS: Record<InlineFieldKind, typeof TextCursorInput> = {
  text: TextCursorInput,
  number: Hash,
  date: CalendarDays,
  time: Clock,
  datetime: CalendarDays,
  select: ListChecks,
  yes_no: ToggleLeft,
}

const CHIP = 'inline-flex max-w-[16rem] cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-xs font-medium leading-5'

function FieldChip({ node, selected }: ReactNodeViewProps) {
  const kind = (node.attrs.kind as InlineFieldKind) in KIND_ICONS ? (node.attrs.kind as InlineFieldKind) : 'text'
  const Icon = KIND_ICONS[kind]
  const staff = node.attrs.filledBy === 'staff'
  return (
    <NodeViewWrapper
      as="span"
      className={cn(CHIP, staff ? 'border-sky-300 bg-sky-50 text-sky-800' : 'border-green-300 bg-green-50 text-green-800', selected && 'ring-2 ring-green-500')}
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

// ── Block fields ────────────────────────────────────────────────────────────

const BLOCK_CARD = 'my-2 cursor-pointer rounded-lg border bg-white px-3 py-2 text-sm'

function BlockFrame({ selected, staff, children, icon: Icon, title }: { selected: boolean; staff?: boolean; children: React.ReactNode; icon: typeof PenLine; title: string }) {
  return (
    <NodeViewWrapper className={cn(BLOCK_CARD, staff ? 'border-sky-200' : 'border-green-200', selected && 'ring-2 ring-green-500')} data-drag-handle>
      <p className={cn('mb-1 flex items-center gap-1.5 text-xs font-semibold', staff ? 'text-sky-800' : 'text-green-800')} contentEditable={false}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {title}
        {staff && <span className="font-normal text-sky-600">· filled by the property</span>}
      </p>
      <div contentEditable={false}>{children}</div>
    </NodeViewWrapper>
  )
}

function LongTextView({ node, selected }: ReactNodeViewProps) {
  const lines = Number(node.attrs.lines) || 3
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={TextCursorInput} title={`${String(node.attrs.label)}${node.attrs.required ? ' *' : ''}`}>
      {Array.from({ length: Math.min(lines, 6) }, (_, index) => (
        <div key={index} className="h-5 border-b border-dashed border-gray-300" />
      ))}
    </BlockFrame>
  )
}

function AcknowledgementView({ node, selected }: ReactNodeViewProps) {
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={CheckSquare} title={`Acknowledgement${node.attrs.required ? ' *' : ''}`}>
      <p className="flex gap-2 text-gray-700">
        <span className="mt-0.5 inline-block h-3.5 w-3.5 shrink-0 rounded border border-gray-400" aria-hidden="true" />
        <span className="whitespace-pre-line">{String(node.attrs.statement || node.attrs.label)}</span>
      </p>
    </BlockFrame>
  )
}

function SignatureView({ node, selected }: ReactNodeViewProps) {
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={PenLine} title={`${String(node.attrs.label)}${node.attrs.required ? ' *' : ''}`}>
      <div className="flex items-end gap-6 pt-4 text-xs text-gray-500">
        <div className="w-64 border-b border-gray-400 pb-0.5 text-center">{node.attrs.withName ? 'Signature over printed name' : 'Signature'}</div>
        {node.attrs.withDate ? <div className="w-28 border-b border-gray-400 pb-0.5 text-center">Date</div> : null}
      </div>
    </BlockFrame>
  )
}

function RepeatingTableView({ node, selected }: ReactNodeViewProps) {
  const columns = Array.isArray(node.attrs.columns) ? (node.attrs.columns as Array<{ label?: string }>) : []
  return (
    <BlockFrame selected={selected} staff={node.attrs.filledBy === 'staff'} icon={Rows3} title={`${String(node.attrs.label)} · up to ${String(node.attrs.maxRows)} rows${node.attrs.required ? ' *' : ''}`}>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className="w-8 border border-gray-300 bg-gray-50 px-1 py-1">#</th>
            {columns.map((column, index) => (
              <th key={index} className="border border-gray-300 bg-gray-50 px-2 py-1 text-left">
                {column.label || `Column ${index + 1}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[1, 2].map((row) => (
            <tr key={row}>
              <td className="border border-gray-300 px-1 py-2 text-center text-gray-400">{row}</td>
              {columns.map((_, index) => (
                <td key={index} className="border border-gray-300" />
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
    <NodeViewWrapper className={cn('my-4 flex cursor-pointer items-center gap-3 text-[11px] font-medium uppercase tracking-wide text-gray-400', selected && 'text-green-700')} data-drag-handle>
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

/** Images with a width (percent of the line). */
export const SizedImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => Number.parseInt((element as HTMLElement).style.width, 10) || null,
        renderHTML: (attributes) => (attributes.width ? { style: `width: ${attributes.width}%` } : {}),
      },
    }
  },
}).configure({ inline: false, allowBase64: false })

// ── Unique keys ─────────────────────────────────────────────────────────────

export const KEYED_NODES = new Set(['field', 'longText', 'acknowledgement', 'signatureBlock', 'repeatingTable'])

function partsOf(type: string, key: string) {
  return type === 'signatureBlock' ? [key, `${key}_name`, `${key}_date`] : [key]
}

/**
 * A transaction giving every field a valid key no other field uses (a pasted or duplicated field gets the next free
 * key), or null when all keys are fine. Signature blocks reserve their _name and _date keys.
 */
export function fixFieldKeys(state: EditorState): Transaction | null {
  const all = new Set<string>()
  state.doc.descendants((node) => {
    if (KEYED_NODES.has(node.type.name) && typeof node.attrs.key === 'string' && node.attrs.key) partsOf(node.type.name, node.attrs.key).forEach((part) => all.add(part))
  })
  const taken = new Set<string>()
  const tr = state.tr
  let changed = false
  state.doc.descendants((node, pos) => {
    if (!KEYED_NODES.has(node.type.name)) return
    let key = typeof node.attrs.key === 'string' ? node.attrs.key : ''
    const invalid = !KEY_PATTERN.test(key) || key.startsWith('t_') || (node.type.name === 'signatureBlock' && key.length > SIGNATURE_KEY_MAX)
    if (invalid || partsOf(node.type.name, key).some((part) => taken.has(part))) {
      key = nextDocumentKey(new Set([...all, ...taken]))
      partsOf('signatureBlock', key).forEach((part) => all.add(part))
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, key })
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

/** Everything the document form editor understands (shared by the editor and the schema tests). */
export function documentEditorExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, blockquote: false, code: false, codeBlock: false, strike: false, link: false }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Table.configure({ resizable: true, lastColumnResizable: false }),
    TableRow,
    TableHeader,
    TableCell,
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
  ]
}
