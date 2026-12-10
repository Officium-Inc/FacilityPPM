'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import { TableMap, isInTable, selectedRect } from '@tiptap/pm/tables'
import {
  Bold,
  Braces,
  CalendarDays,
  CheckSquare,
  Clock,
  Columns2,
  GripVertical,
  Hash,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Move,
  PenLine,
  Receipt,
  Rows3,
  ScissorsLineDashed,
  SlidersHorizontal,
  Square,
  Table2,
  TextCursorInput,
  Ticket,
  ToggleLeft,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { PREFILL_LABELS, type BuilderPage } from '@/lib/forms/builder'
import {
  FLOATING_LABELS,
  INLINE_FIELD_KINDS,
  INLINE_FIELD_LABELS,
  SIGNATURE_KEY_MAX,
  documentKeys,
  nextDocumentKey,
  pricingOptionsOf,
  pricingTableNode,
  signatureKeys,
  upgradeDocument,
  type DocTable,
  type FloatingKind,
  type InlineFieldKind,
} from '@/lib/forms/document'
import { FLOATING_SIZES, INDENT_STEP, LEGACY_LAYOUT, PX_PER_PT, footerBottom, hasHeaderText, headerTop, paperPt, paperVars, pt, type DocumentLayout } from '@/lib/forms/document-style'
import { SAMPLE_PRICING, isPricingRole, pricingTotals, type PricingRole, type PricingRowOptions } from '@/lib/forms/pricing'
import { PREFILL_BINDINGS, type PrefillBinding } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'
import FieldProperties, { type ConditionTarget, type SelectedNode } from './FieldProperties'
import FloatingLayer, { type FloatingApi, type FloatingItem } from './FloatingLayer'
import { DocumentToolbar, TableToolbar, toolbarState } from './DocumentToolbar'
import { PageSetupMenu } from './PageSetupMenu'
import TableHandles from './TableHandles'
import { KEYED_NODES, documentEditorExtensions, fixBlockIds, fixPricingTables, newBlockId, paperSettings } from './nodes'
import PricingProperties, { type PricingContext } from './PricingProperties'
import { HeaderFooterLine, PageLetterhead, type DocumentLetterhead } from './PaperPage'

/**
 * The document form editor (D38), a full-screen workspace like Word or PandaDoc: an outline of the form's fields on
 * the left; in the middle the page at its printed size (margins, fonts, letterhead, header/footer, lines where pages
 * end), with fields in the text or placed freely anywhere on it; on the right the fields and blocks to click or drag,
 * and the properties of what is selected. Loaded only on the template's editor page, through next/dynamic. It
 * produces Tiptap JSON (page layout and free fields are attributes of the document); the server keeps only what
 * lib/forms/document.ts allows.
 */

interface Props {
  value: JSONContent
  onChange: (doc: JSONContent) => void
  /** Uploads an image and resolves to its URL (or null when the upload failed). */
  onUploadImage?: (file: File) => Promise<string | null>
  disabled?: boolean
  /** Paper, orientation and the control number label printed top right ('' = none). */
  page: BuilderPage
  onPageChange?: (patch: Partial<BuilderPage>) => void
  letterhead: DocumentLetterhead
  /** The form's name, for {form} in the header and footer preview. */
  formName?: string
}

const DROP_TYPE = 'application/x-tenant360-form-insert'
const SELECTABLE = new Set([...KEYED_NODES, 'token', 'controlNo', 'image'])
const ZOOMS = [0.75, 1, 1.25] as const

interface InsertItem {
  id: string
  label: string
  group: 'Fields' | 'Blocks' | 'Text'
  icon: typeof Bold
  keywords: string
  /** Dragged onto the page, the field is placed freely as this kind. */
  float?: FloatingKind
  hint?: string
  run: (editor: Editor) => void
}

function newKey(editor: Editor) {
  return nextDocumentKey(documentKeys(editor.getJSON()))
}

/** Inserts a node at the cursor and selects it, so its properties open. */
function insertAndSelect(editor: Editor, content: JSONContent) {
  const position = editor.state.selection.from
  editor.chain().focus().insertContent(content).run()
  const { doc } = editor.state
  for (let pos = Math.max(0, position - 1); pos <= Math.min(doc.content.size - 1, position + 2); pos++) {
    const node = doc.nodeAt(pos)
    if (node && node.type.name === content.type && (!content.attrs?.key || node.attrs.key === content.attrs.key)) {
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(doc, pos)))
      return
    }
  }
}

function inlineField(kind: InlineFieldKind, editor: Editor) {
  insertAndSelect(editor, {
    type: 'field',
    attrs: { key: newKey(editor), kind, label: INLINE_FIELD_LABELS[kind], ...(kind === 'select' ? { options: ['Option 1', 'Option 2'] } : {}), size: kind === 'text' ? 'medium' : 'short' },
  })
}

function insertToken(editor: Editor, binding: PrefillBinding) {
  insertAndSelect(editor, { type: 'token', attrs: { binding } })
}

const inlineItem = (kind: InlineFieldKind, icon: typeof Bold, keywords: string): InsertItem => ({
  id: kind,
  label: INLINE_FIELD_LABELS[kind],
  group: 'Fields',
  icon,
  keywords,
  float: kind,
  run: (editor) => inlineField(kind, editor),
})

const INSERT_ITEMS: InsertItem[] = [
  inlineItem('text', TextCursorInput, 'text input name'),
  inlineItem('number', Hash, 'number quantity amount'),
  inlineItem('date', CalendarDays, 'date day'),
  inlineItem('time', Clock, 'time hour'),
  inlineItem('datetime', CalendarDays, 'datetime when'),
  inlineItem('select', ListChecks, 'choice select dropdown option'),
  inlineItem('yes_no', ToggleLeft, 'yes no boolean'),
  {
    id: 'checkbox',
    label: 'Checkbox',
    group: 'Fields',
    icon: Square,
    keywords: 'checkbox tick box agree',
    float: 'checkbox',
    run: (editor) => insertAndSelect(editor, { type: 'acknowledgement', attrs: { key: newKey(editor), label: 'Checkbox', statement: 'I agree.', required: false } }),
  },
  {
    id: 'signature',
    label: 'Signature',
    group: 'Fields',
    icon: PenLine,
    keywords: 'signature sign',
    float: 'signature',
    run: (editor) => insertAndSelect(editor, { type: 'signatureBlock', attrs: { key: newKey(editor), label: 'Signature', required: true, withName: true, withDate: true } }),
  },
  {
    id: 'longText',
    label: 'Long text',
    group: 'Fields',
    icon: TextCursorInput,
    keywords: 'long text paragraph details description notes',
    float: 'longText',
    run: (editor) => insertAndSelect(editor, { type: 'longText', attrs: { key: newKey(editor), label: 'Details', lines: 3 } }),
  },
  {
    id: 'acknowledgement',
    label: 'Acknowledgement',
    group: 'Fields',
    icon: CheckSquare,
    keywords: 'checkbox agree acknowledge undertaking statement',
    hint: 'Block',
    run: (editor) => insertAndSelect(editor, { type: 'acknowledgement', attrs: { key: newKey(editor), label: 'Acknowledgement', statement: 'I have read and agree to the rules.', required: true } }),
  },
  {
    id: 'repeatingTable',
    label: 'Repeating table',
    group: 'Fields',
    icon: Rows3,
    keywords: 'items list rows personnel repeating table',
    hint: 'Block',
    run: (editor) => insertAndSelect(editor, { type: 'repeatingTable', attrs: { key: newKey(editor), label: 'Items', columns: [{ label: 'Description', type: 'text', required: true }, { label: 'Quantity', type: 'number' }], maxRows: 10, pdfRows: 5 } }),
  },
  {
    id: 'pricingTable',
    label: 'Pricing table',
    group: 'Fields',
    icon: Receipt,
    keywords: 'pricing price quote quotation fee cost total vat tax discount',
    hint: 'Block',
    // A table with column types and two sample items, edited like any table
    run: (editor) => {
      editor.chain().focus().insertContent(pricingTableNode({ key: newKey(editor), label: 'Pricing' }, SAMPLE_PRICING) as JSONContent).run()
    },
  },
  { id: 'token', label: 'Merge field', group: 'Fields', icon: Braces, keywords: 'merge company name auto prefill', hint: 'In text', run: (editor) => insertToken(editor, 'company.name') },
  { id: 'controlNo', label: 'Control number', group: 'Fields', icon: Ticket, keywords: 'control number serial', hint: 'In text', run: (editor) => insertAndSelect(editor, { type: 'controlNo' }) },
  { id: 'h1', label: 'Title', group: 'Text', icon: Heading1, keywords: 'title heading h1', run: (editor) => editor.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading', group: 'Text', icon: Heading2, keywords: 'heading section h2', run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Subheading', group: 'Text', icon: Heading3, keywords: 'subheading h3', run: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'bullets', label: 'Bulleted list', group: 'Text', icon: List, keywords: 'list bullets', run: (editor) => editor.chain().focus().toggleBulletList().run() },
  { id: 'numbers', label: 'Numbered list', group: 'Text', icon: ListOrdered, keywords: 'list numbers ordered', run: (editor) => editor.chain().focus().toggleOrderedList().run() },
  { id: 'table', label: 'Table', group: 'Blocks', icon: Table2, keywords: 'table grid', run: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  {
    id: 'notice',
    label: 'Notice box',
    group: 'Blocks',
    icon: Info,
    keywords: 'notice note box warning rules',
    run: (editor) => editor.chain().focus().insertContent({ type: 'notice', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Notice' }] }] }).run(),
  },
  {
    id: 'columns',
    label: 'Two columns',
    group: 'Blocks',
    icon: Columns2,
    keywords: 'columns two side by side layout',
    run: (editor) => editor.chain().focus().insertContent({ type: 'columns', content: [{ type: 'column', content: [{ type: 'paragraph' }] }, { type: 'column', content: [{ type: 'paragraph' }] }] }).run(),
  },
  { id: 'pageBreak', label: 'Page break', group: 'Blocks', icon: ScissorsLineDashed, keywords: 'page break new page', run: (editor) => editor.chain().focus().insertContent({ type: 'pageBreak' }).run() },
  { id: 'divider', label: 'Divider', group: 'Blocks', icon: Minus, keywords: 'divider line rule', run: (editor) => editor.chain().focus().setHorizontalRule().run() },
]

const ITEM_BY_ID = new Map(INSERT_ITEMS.map((item) => [item.id, item]))

/** A palette entry: click to insert at the cursor, or drag onto the page. */
function PaletteButton({ id, label, icon: Icon, hint, free, disabled, onInsert }: { id: string; label: string; icon: typeof Bold; hint?: string; free?: boolean; disabled?: boolean; onInsert: () => void }) {
  return (
    <button
      type="button"
      draggable={!disabled}
      disabled={disabled}
      onDragStart={(event) => {
        event.dataTransfer.setData(DROP_TYPE, id)
        event.dataTransfer.effectAllowed = 'copy'
      }}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onInsert}
      className="group flex w-full cursor-grab items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-left text-sm text-gray-800 transition-colors hover:border-green-400 hover:bg-green-50 active:cursor-grabbing disabled:opacity-40"
      title={free ? `${label}: drag onto the page to place it anywhere, or click to put it in the text at the cursor` : `${label}: click to insert at the cursor, or drag onto the page`}
    >
      <Icon className="h-4 w-4 shrink-0 text-gray-500 group-hover:text-green-700" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {free ? <Move className="h-3.5 w-3.5 shrink-0 text-gray-300 group-hover:text-green-600" aria-label="Can be placed anywhere" /> : hint ? <span className="text-[10px] uppercase tracking-wide text-gray-300">{hint}</span> : null}
      <GripVertical className="h-3.5 w-3.5 shrink-0 text-gray-300" aria-hidden="true" />
    </button>
  )
}

interface SlashState {
  query: string
  from: number
  to: number
  left: number
  top: number
  index: number
}

interface OutlineItem {
  id: string
  pos: number | null
  floating: string | null
  name: string
  label: string
  detail: string
  required: boolean
  staff: boolean
}

const OUTLINE_DETAIL: Record<string, string> = {
  longText: 'Long text',
  acknowledgement: 'Acknowledgement',
  signatureBlock: 'Signature',
  repeatingTable: 'Repeating table',
  pricingTable: 'Pricing table',
  token: 'Merge field',
  controlNo: 'Control number',
}

type Tab = 'fields' | 'blocks' | 'properties'

/** Is this position inside a table cell (a dropped field goes in the cell's text instead of floating)? */
function inTableCell(editor: Editor, pos: number) {
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size))
  for (let depth = $pos.depth; depth > 0; depth--) {
    const name = $pos.node(depth).type.name
    if (name === 'tableCell' || name === 'tableHeader') return true
  }
  return false
}

/** The default box of a kind (a checkbox is square). */
function sizeOf(kind: FloatingKind) {
  return FLOATING_SIZES[kind]
}

/** The pricing table the cursor is in, with the row and column it is in (null outside one). */
function pricingContextOf(editor: Editor): PricingContext | null {
  const { state } = editor
  if (!isInTable(state)) return null
  let rect: ReturnType<typeof selectedRect>
  try {
    rect = selectedRect(state)
  } catch {
    return null
  }
  const { table, tableStart, map } = rect
  const settings = table.attrs.pricing as PricingContext['settings'] | null
  if (!settings) return null
  const options = pricingOptionsOf(table.toJSON() as DocTable)
  let rowPos = tableStart
  for (let index = 0; index < rect.top; index++) rowPos += table.child(index).nodeSize
  const rowOptions = rect.top > 0 ? ((table.child(rect.top).attrs.item ?? null) as PricingRowOptions | null) : null
  const head = table.nodeAt(map.map[rect.left])
  return {
    pos: tableStart - 1,
    settings,
    row: { index: rect.top, pos: rowPos, options: rowOptions, isItem: Boolean(rowOptions && options.items.some((item) => item.id === rowOptions.id)) },
    column: { index: rect.left, role: isPricingRole(head?.attrs.role) ? head.attrs.role : null },
    items: options.items.length,
    total: pricingTotals(options, undefined).total,
  }
}

/** An object without its empty values (attributes stay as small as the server keeps them). */
function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== '')) as T
}

/** Field blocks that can be lifted off the text as free fields. */
const BLOCK_TO_FREE = new Set(['signatureBlock', 'acknowledgement', 'longText'])

const round1 = (value: number) => Math.round(value * 2) / 2

export default function DocumentEditor({ value, onChange, onUploadImage, disabled, page, onPageChange, letterhead, formName = 'Form' }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const pageBox = useRef<HTMLDivElement>(null)
  const layerRef = useRef<FloatingApi>(null)
  const [box, setBox] = useState<HTMLDivElement | null>(null)
  const [pageBoxHeight, setPageBoxHeight] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [tab, setTab] = useState<Tab>('fields')
  const lastPaletteTab = useRef<Tab>('fields')
  const [zoom, setZoom] = useState<'fit' | (typeof ZOOMS)[number]>('fit')
  const [canvasWidth, setCanvasWidth] = useState(0)
  const [selectedFloating, setSelectedFloating] = useState<string | null>(null)
  const slashRef = useRef<SlashState | null>(null)
  slashRef.current = slash
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const paper = paperPt(page)
  const pageWidth = paper.width * PX_PER_PT
  const pageHeight = paper.height * PX_PER_PT
  const fit = canvasWidth > 0 ? Math.min(1.25, Math.max(0.4, (canvasWidth - 80) / pageWidth)) : 1
  const scale = zoom === 'fit' ? fit : zoom

  const slashItems = useMemo(() => {
    const query = slash?.query.toLowerCase() ?? ''
    return INSERT_ITEMS.filter((item) => !query || item.label.toLowerCase().includes(query) || item.keywords.includes(query)).slice(0, 9)
  }, [slash?.query])
  const slashItemsRef = useRef(slashItems)
  slashItemsRef.current = slashItems

  const editor = useEditor({
    immediatelyRender: false,
    editable: !disabled,
    extensions: documentEditorExtensions(),
    // Drafts from before pricing tables were tables open as tables
    content: upgradeDocument(value),
    editorProps: {
      attributes: { class: 'min-h-[12rem]', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Form document' },
      handleKeyDown: (_view, event) => {
        const state = slashRef.current
        if (!state) return false
        const items = slashItemsRef.current
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          const step = event.key === 'ArrowDown' ? 1 : -1
          setSlash({ ...state, index: (state.index + step + items.length) % Math.max(1, items.length) })
          return true
        }
        if (event.key === 'Enter' && items[state.index]) {
          runSlash(items[state.index])
          return true
        }
        if (event.key === 'Escape') {
          setSlash(null)
          return true
        }
        return false
      },
      // Palette drops are handled by the page (they may land outside the text); keep ProseMirror out of them
      handleDrop: (_view, event) => Boolean(event.dataTransfer?.types.includes(DROP_TYPE)),
    },
    // Older documents get their block ids, and pricing tables their counted amounts, when they open (not an undo step)
    onCreate: ({ editor: created }) => {
      for (const fix of [fixBlockIds, fixPricingTables]) {
        const tr = fix(created.state)
        if (tr) created.view.dispatch(tr.setMeta('addToHistory', false))
      }
    },
    onUpdate: ({ editor: current }) => onChangeRef.current(current.getJSON()),
  })

  // The zoom, for node views that resize by dragging (images)
  useEffect(() => {
    if (!editor) return
    const storage = paperSettings(editor)
    if (storage) storage.scale = scale
  }, [editor, scale])

  // Fit the page to the available width; follow the page's height as the document grows
  useEffect(() => {
    const element = canvas.current
    const sheet = pageBox.current
    if (!element || !sheet) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === element) setCanvasWidth(entry.contentRect.width)
        else setPageBoxHeight((entry.target as HTMLElement).offsetHeight)
      }
    })
    observer.observe(element)
    observer.observe(sheet)
    return () => observer.disconnect()
  }, [])

  // The "/" menu: open while the text before the cursor ends with "/word"
  useEffect(() => {
    if (!editor) return
    const check = () => {
      const { selection } = editor.state
      const frame = canvas.current
      if (!selection.empty || !frame) return setSlash(null)
      const { $from } = selection
      const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 40), $from.parentOffset, undefined, '￼')
      const match = /(?:^|\s)\/([a-z]*)$/i.exec(before)
      if (!match) return setSlash(null)
      const coords = editor.view.coordsAtPos($from.pos)
      const frameRect = frame.getBoundingClientRect()
      const query = match[1]
      setSlash((current) => ({
        query,
        from: $from.pos - query.length - 1,
        to: $from.pos,
        left: coords.left - frameRect.left + frame.scrollLeft,
        top: coords.bottom - frameRect.top + frame.scrollTop + 4,
        index: current && current.query === query ? current.index : 0,
      }))
    }
    // Clicking into the text leaves a selected free field
    const leaveFloating = () => {
      if (editor.isFocused) setSelectedFloating(null)
    }
    editor.on('update', check)
    editor.on('selectionUpdate', check)
    editor.on('selectionUpdate', leaveFloating)
    editor.on('focus', leaveFloating)
    return () => {
      editor.off('update', check)
      editor.off('selectionUpdate', check)
      editor.off('selectionUpdate', leaveFloating)
      editor.off('focus', leaveFloating)
    }
  }, [editor])

  useEffect(() => {
    editor?.setEditable(!disabled)
  }, [editor, disabled])

  function runSlash(item: InsertItem) {
    const state = slashRef.current
    if (!editor || !state) return
    editor.chain().focus().deleteRange({ from: state.from, to: state.to }).run()
    setSlash(null)
    item.run(editor)
  }

  const view = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) return null
      const { selection } = current.state
      const node = selection instanceof NodeSelection ? selection.node : null
      const floating = (Array.isArray(current.state.doc.attrs.floating) ? current.state.doc.attrs.floating : []) as FloatingItem[]
      const outline: OutlineItem[] = []
      const floatingByAnchor = new Map<string, FloatingItem[]>()
      for (const item of floating) floatingByAnchor.set(item.anchor, [...(floatingByAnchor.get(item.anchor) ?? []), item])
      // In-text and block fields in reading order, each block's free fields after it
      current.state.doc.forEach((block, offset) => {
        const visit = (child: typeof block, pos: number) => {
          const name = child.type.name
          const pricing = name === 'table' ? (child.attrs.pricing as PricingContext['settings'] | null) : null
          if (pricing) {
            outline.push({ id: `n${pos}`, pos, floating: null, name: 'pricingTable', label: pricing.label || 'Pricing', detail: 'Pricing table', required: pricing.required === true, staff: pricing.filledBy === 'staff' })
            return
          }
          if (!KEYED_NODES.has(name) && name !== 'token' && name !== 'controlNo') return
          outline.push({
            id: `n${pos}`,
            pos,
            floating: null,
            name,
            label: name === 'token' ? PREFILL_LABELS[child.attrs.binding as PrefillBinding] ?? 'Merge field' : name === 'controlNo' ? 'Control number' : String(child.attrs.label || 'Field'),
            detail: name === 'field' ? INLINE_FIELD_LABELS[child.attrs.kind as InlineFieldKind] ?? 'Field' : OUTLINE_DETAIL[name] ?? name,
            required: child.attrs.required === true,
            staff: child.attrs.filledBy === 'staff',
          })
        }
        visit(block, offset)
        block.descendants((child, pos) => visit(child, offset + 1 + pos))
        const items = typeof block.attrs.id === 'string' ? floatingByAnchor.get(block.attrs.id) ?? [] : []
        for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
          outline.push({
            id: `f${String(item.attrs.key)}`,
            pos: null,
            floating: String(item.attrs.key),
            name: 'floating',
            label: String(item.attrs.label || FLOATING_LABELS[item.kind]),
            detail: `${FLOATING_LABELS[item.kind]} · free`,
            required: item.attrs.required === true,
            staff: item.attrs.filledBy === 'staff',
          })
        }
      })
      return {
        selected: node && SELECTABLE.has(node.type.name) ? { name: node.type.name, attrs: { ...node.attrs }, pos: selection.from } : null,
        outline,
        floating,
        layout: (current.state.doc.attrs.layout ?? null) as DocumentLayout | null,
        toolbar: toolbarState(current),
        pricing: pricingContextOf(current),
      }
    },
  })

  const layout = view?.layout ?? LEGACY_LAYOUT
  const legacy = !view?.layout
  const floating = useMemo(() => view?.floating ?? [], [view?.floating])
  const floatingItem = selectedFloating ? floating.find((item) => String(item.attrs.key) === selectedFloating) ?? null : null

  // Selecting a field opens its properties; leaving it goes back to the palette
  const selectedPos = view?.selected?.pos ?? null
  const pricingPos = view?.pricing?.pos ?? null
  const selectionKey = selectedPos !== null ? `n${selectedPos}` : selectedFloating ? `f${selectedFloating}` : pricingPos !== null ? `p${pricingPos}` : null
  useEffect(() => {
    if (selectionKey !== null) setTab('properties')
    else setTab((current) => (current === 'properties' ? lastPaletteTab.current : current))
  }, [selectionKey])

  // A free field that was removed (undo, delete) is no longer selected
  useEffect(() => {
    if (selectedFloating && !floatingItem) setSelectedFloating(null)
  }, [floatingItem, selectedFloating])

  /** Fields other than the selected one, for "required only when …". */
  const targets = useMemo<ConditionTarget[]>(() => {
    if (!editor || selectionKey === null) return []
    const list: ConditionTarget[] = []
    editor.state.doc.descendants((node) => {
      if (!KEYED_NODES.has(node.type.name) || node.type.name === 'signatureBlock' || node.type.name === 'repeatingTable') return
      const kind = node.attrs.kind === 'yes_no' ? 'yes_no' : node.attrs.kind === 'select' ? 'select' : 'other'
      list.push({ key: String(node.attrs.key), label: String(node.attrs.label || node.attrs.key), kind, options: Array.isArray(node.attrs.options) ? node.attrs.options : [] })
    })
    for (const item of floating) {
      if (item.kind === 'signature') continue
      const kind = item.kind === 'yes_no' ? 'yes_no' : item.kind === 'select' ? 'select' : 'other'
      list.push({ key: String(item.attrs.key), label: String(item.attrs.label || item.attrs.key), kind, options: Array.isArray(item.attrs.options) ? (item.attrs.options as string[]) : [] })
    }
    return list
  }, [editor, floating, selectionKey])

  // ── Pricing tables: settings, the row's options, the column's type ──────
  function updatePricing(patch: Partial<PricingContext['settings']>) {
    const context = view?.pricing
    const node = context && editor ? editor.state.doc.nodeAt(context.pos) : null
    if (!editor || !node || node.type.name !== 'table' || !node.attrs.pricing) return
    editor.view.dispatch(editor.state.tr.setNodeMarkup(context!.pos, undefined, { ...node.attrs, pricing: compact({ ...node.attrs.pricing, ...patch }) }))
  }

  function updatePricingRow(patch: Partial<PricingRowOptions>) {
    const context = view?.pricing
    const row = context && editor ? editor.state.doc.nodeAt(context.row.pos) : null
    if (!editor || !row || row.type.name !== 'tableRow' || context!.row.index === 0) return
    editor.view.dispatch(editor.state.tr.setNodeMarkup(context!.row.pos, undefined, { ...row.attrs, item: compact({ ...(row.attrs.item ?? {}), ...patch }) }))
  }

  /** The first row's cell at the cursor's column gets the type (another column holding it loses it). */
  function setPricingRole(role: PricingRole | null) {
    const context = view?.pricing
    const table = context && editor ? editor.state.doc.nodeAt(context.pos) : null
    if (!editor || !table || table.type.name !== 'table') return
    const map = TableMap.get(table)
    const target = map.map[context!.column.index]
    const tr = editor.state.tr
    table.child(0).forEach((cell, offset) => {
      const rel = 1 + offset
      const next = rel === target ? role : cell.attrs.role === role ? null : cell.attrs.role
      if (next !== cell.attrs.role) tr.setNodeMarkup(context!.pos + 1 + rel, undefined, { ...cell.attrs, role: next })
    })
    if (tr.docChanged) editor.view.dispatch(tr)
  }

  function updateSelected(patch: Record<string, unknown>) {
    if (!editor || !view?.selected) return
    const { pos } = view.selected
    const node = editor.state.doc.nodeAt(pos)
    if (!node) return
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...patch })
    tr.setSelection(NodeSelection.create(tr.doc, pos))
    editor.view.dispatch(tr)
  }

  function deleteSelected() {
    if (!editor || !view?.selected) return
    editor.chain().focus().deleteSelection().run()
  }

  const setFloating = useCallback(
    (next: FloatingItem[]) => {
      if (!editor) return
      editor.view.dispatch(editor.state.tr.setDocAttribute('floating', next))
    },
    [editor]
  )

  function updateFloating(patch: Record<string, unknown>) {
    if (!editor || !floatingItem) return
    const { kind, ...attrs } = patch
    const items = (editor.state.doc.attrs.floating ?? []) as FloatingItem[]
    setFloating(
      items.map((item) => {
        if (String(item.attrs.key) !== selectedFloating) return item
        const nextKind = typeof kind === 'string' ? (kind as FloatingKind) : item.kind
        // A box keeps its size, except to and from the small square of a checkbox
        const resize = nextKind !== item.kind && (nextKind === 'checkbox' || item.kind === 'checkbox') ? { w: sizeOf(nextKind).w, h: sizeOf(nextKind).h } : {}
        return { ...item, ...resize, kind: nextKind, attrs: { ...item.attrs, ...attrs } }
      })
    )
  }

  function deleteFloating() {
    if (!editor || !selectedFloating) return
    setFloating(((editor.state.doc.attrs.floating ?? []) as FloatingItem[]).filter((item) => String(item.attrs.key) !== selectedFloating))
    setSelectedFloating(null)
    editor.commands.focus()
  }

  /**
   * A field block lifted off the text and placed freely where it was (one undo step). The text keeps the block's
   * room as empty lines (an acknowledgement keeps its statement, a long text its label), so nothing moves under the
   * new boxes. A signature block becomes a signature field, with its printed name and date as free fields under the
   * same keys, so its answers keep their shape.
   */
  function blockToFloat() {
    const layer = layerRef.current
    if (!editor || !view?.selected || !layer || !BLOCK_TO_FREE.has(view.selected.name)) return
    const { pos, name } = view.selected
    const { state } = editor
    const node = state.doc.nodeAt(pos)
    const dom = editor.view.nodeDOM(pos)
    if (!node || !(dom instanceof HTMLElement)) return
    const rect = dom.getBoundingClientRect()
    const origin = layer.point(rect.left, rect.top)
    const corner = layer.point(rect.right, rect.bottom)
    if (!origin || !corner) return
    const attrs = node.attrs
    const common: Record<string, unknown> = { key: attrs.key, label: attrs.label }
    if (attrs.required === true) common.required = true
    if (attrs.filledBy === 'staff') common.filledBy = 'staff'
    if (attrs.help) common.help = attrs.help
    if (attrs.requiredIf) common.requiredIf = attrs.requiredIf
    const staff = attrs.filledBy === 'staff'
    const { schema } = state
    const lineHeight = layout.fontSize * layout.lineHeight + layout.paragraphAfter
    const linesFor = (height: number) => Math.min(12, Math.max(1, Math.ceil(height / lineHeight)))

    // Boxes relative to the block's top-left, and what stays in the text
    const boxes: Array<Omit<FloatingItem, 'anchor'>> = []
    let first: (id: string | null) => ReturnType<typeof schema.nodes.paragraph.create>
    let spacers = 0
    if (name === 'signatureBlock') {
      const size = sizeOf('signature')
      const parts = signatureKeys(String(attrs.key))
      boxes.push({ x: 0, y: 0, w: size.w, h: size.h, kind: 'signature', attrs: common })
      let height = size.h
      if (attrs.withName !== false) {
        const text = sizeOf('text')
        boxes.push({ x: 0, y: size.h + 4, w: size.w, h: text.h, kind: 'text', attrs: { ...common, key: parts.name, label: `${String(attrs.label)} — printed name`, ...(staff ? {} : { prefill: 'member.name' }) } })
        height += 4 + text.h
      }
      if (attrs.withDate === true) {
        // On the printed name's line (or level with the box's bottom), to the right
        const date = sizeOf('date')
        const y = attrs.withName !== false ? size.h + 4 : size.h - date.h
        boxes.push({ x: size.w + 24, y, w: date.w, h: date.h, kind: 'date', attrs: { ...common, key: parts.date, label: `${String(attrs.label)} — date`, ...(staff ? {} : { prefill: 'today' }) } })
      }
      first = (id) => schema.nodes.paragraph.create(id ? { id } : null)
      spacers = linesFor(height + 4) - 1
    } else if (name === 'acknowledgement') {
      // The statement stays as text, indented; the box sits in the indent, on the first line
      const size = sizeOf('checkbox')
      const statement = String(attrs.statement || attrs.label)
      boxes.push({ x: INDENT_STEP - size.w - 4, y: Math.max(0, round1((layout.fontSize * layout.lineHeight - size.h) / 2)), w: size.w, h: size.h, kind: 'checkbox', attrs: { ...common, statement } })
      const content = statement.split('\n').flatMap((line, index) => [...(index ? [schema.nodes.hardBreak.create()] : []), ...(line ? [schema.text(line)] : [])])
      first = (id) => schema.nodes.paragraph.create({ ...(id ? { id } : {}), indent: 1 }, content)
    } else {
      // Long text: the label stays as a bold line, the box takes the block's width under it
      const lines = Math.min(12, Math.max(2, Number(attrs.lines) || 3))
      const height = lines * 15
      boxes.push({ x: 0, y: round1(lineHeight), w: Math.max(sizeOf('longText').w, round1(corner.x - origin.x)), h: height, kind: 'longText', attrs: { ...common, ...(attrs.prefill && !staff ? { prefill: attrs.prefill } : {}) } })
      first = (id) => schema.nodes.paragraph.create(id ? { id } : null, schema.text(String(attrs.label || 'Details'), [schema.marks.bold.create()]))
      spacers = linesFor(height + 4)
    }

    // Pinned to the new first line when the block is at the top level, else to the block that holds it
    const topLevel = state.doc.resolve(pos).depth === 0
    const taken = new Set<string>()
    state.doc.forEach((child) => {
      if (typeof child.attrs.id === 'string') taken.add(child.attrs.id)
    })
    const id = topLevel ? newBlockId(taken) : null
    const located = topLevel ? { anchor: id as string, x: origin.x, y: 0 } : layer.locate(rect.left, rect.top)
    if (!located) return
    const replacement = [first(id), ...Array.from({ length: spacers }, () => schema.nodes.paragraph.create())]
    const added: FloatingItem[] = boxes.map((item) => ({ ...item, anchor: located.anchor, x: round1(located.x + item.x), y: round1(located.y + item.y) }))
    const tr = state.tr.replaceWith(pos, pos + node.nodeSize, replacement)
    tr.setDocAttribute('floating', [...((state.doc.attrs.floating ?? []) as FloatingItem[]), ...added])
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos + 1, tr.doc.content.size))))
    editor.view.dispatch(tr.scrollIntoView())
    setSelectedFloating(String(attrs.key))
  }

  /** A free field back into the text: at the end of its block (a checkbox, signature or long text as a block after it). */
  function floatToText() {
    if (!editor || !floatingItem) return
    const { state } = editor
    let found: { node: typeof state.doc; offset: number } | null = null
    for (let index = 0, offset = 0; index < state.doc.childCount; index++) {
      const node = state.doc.child(index)
      if (node.attrs.id === floatingItem.anchor) found = { node, offset }
      offset += node.nodeSize
    }
    if (!found) return
    const { kind, attrs, h } = floatingItem
    if (kind === 'signature' && String(attrs.key).length > SIGNATURE_KEY_MAX) return
    const common = { key: attrs.key, label: attrs.label, required: attrs.required === true, filledBy: attrs.filledBy ?? 'tenant', help: attrs.help ?? null, requiredIf: attrs.requiredIf ?? null }
    // A signature takes its printed name and date back from the free fields under its keys
    const parts = kind === 'signature' ? signatureKeys(String(attrs.key)) : null
    const items = (state.doc.attrs.floating ?? []) as FloatingItem[]
    const withName = Boolean(parts && items.some((item) => item.attrs.key === parts.name && item.kind === 'text'))
    const withDate = Boolean(parts && items.some((item) => item.attrs.key === parts.date && item.kind === 'date'))
    const removed = new Set([selectedFloating, ...(withName && parts ? [parts.name] : []), ...(withDate && parts ? [parts.date] : [])])
    const tr = state.tr.setDocAttribute(
      'floating',
      items.filter((item) => !removed.has(String(item.attrs.key)))
    )
    const after = found.offset + found.node.nodeSize
    const schema = state.schema
    let selectAt: number
    if ((INLINE_FIELD_KINDS as readonly string[]).includes(kind)) {
      const field = schema.nodes.field.create({
        ...common,
        kind,
        prefill: attrs.prefill ?? null,
        format: attrs.format ?? null,
        options: attrs.options ?? null,
        min: attrs.min ?? null,
        max: attrs.max ?? null,
        integer: attrs.integer === true,
      })
      if (found.node.type.name === 'paragraph' || found.node.type.name === 'heading') {
        selectAt = after - 1
        tr.insert(selectAt, field)
      } else {
        tr.insert(after, schema.nodes.paragraph.create(null, field))
        selectAt = after + 1
      }
    } else {
      const block =
        kind === 'checkbox'
          ? schema.nodes.acknowledgement.create({ ...common, statement: attrs.statement || attrs.label })
          : kind === 'signature'
            ? schema.nodes.signatureBlock.create({ ...common, withName, withDate })
            : schema.nodes.longText.create({ ...common, prefill: attrs.prefill ?? null, lines: Math.min(12, Math.max(2, Math.round(h / 16))) })
      tr.insert(after, block)
      selectAt = after
    }
    tr.setSelection(NodeSelection.create(tr.doc, selectAt))
    editor.view.dispatch(tr.scrollIntoView())
    setSelectedFloating(null)
    editor.commands.focus()
  }

  /** A field in the text lifted off its line and placed freely where it was. */
  function textToFloat() {
    if (!editor || !view?.selected || view.selected.name !== 'field') return
    const { pos } = view.selected
    const node = editor.state.doc.nodeAt(pos)
    const dom = editor.view.nodeDOM(pos)
    if (!node || !(dom instanceof HTMLElement)) return
    const rect = dom.getBoundingClientRect()
    const { kind, size: _size, ...attrs } = node.attrs
    editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize))
    const key = layerRef.current?.place(kind as FloatingKind, rect.left + 1, rect.top, attrs)
    if (key) setSelectedFloating(key)
  }

  const setLayout = useCallback(
    (patch: Partial<DocumentLayout>) => {
      if (!editor) return
      const current = ((editor.state.doc.attrs.layout ?? null) as DocumentLayout | null) ?? LEGACY_LAYOUT
      const next: DocumentLayout = { ...current, ...patch, margins: { ...(patch.margins ?? current.margins) } }
      editor.view.dispatch(editor.state.tr.setDocAttribute('layout', next))
    },
    [editor]
  )

  const selectAt = useCallback(
    (pos: number) => {
      if (!editor) return
      setSelectedFloating(null)
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
      const dom = editor.view.nodeDOM(pos)
      if (dom instanceof HTMLElement) dom.scrollIntoView({ behavior: 'smooth', block: 'center' })
    },
    [editor]
  )

  async function insertImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !editor || !onUploadImage) return
    setUploading(true)
    const url = await onUploadImage(file)
    setUploading(false)
    if (url) insertAndSelect(editor, { type: 'image', attrs: { src: url, alt: file.name.replace(/\.[^.]+$/, '') } })
  }

  /** A palette item dropped on the page: fields float where dropped (in a table cell they go in its text). */
  function onPageDrop(event: React.DragEvent) {
    const id = event.dataTransfer.getData(DROP_TYPE)
    if (!id || !editor || disabled) return
    event.preventDefault()
    const target = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
    const item = id.startsWith('token:') ? null : ITEM_BY_ID.get(id)
    if (item?.float && !(target && inTableCell(editor, target.pos))) {
      layerRef.current?.place(item.float, event.clientX, event.clientY)
      return
    }
    const { state } = editor
    const pos = target ? target.pos : state.doc.content.size
    editor.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(Math.min(pos, state.doc.content.size)))))
    editor.commands.focus()
    if (id.startsWith('token:')) insertToken(editor, id.slice(6) as PrefillBinding)
    else item?.run(editor)
  }

  function chooseTab(next: Tab) {
    if (next !== 'properties') lastPaletteTab.current = next
    setTab(next)
  }

  const off = disabled || !editor
  const fieldItems = INSERT_ITEMS.filter((item) => item.group === 'Fields' && item.id !== 'token')
  const required = view?.outline.filter((item) => item.required).length ?? 0
  const zoomIndex = ZOOMS.indexOf(zoom === 'fit' ? ZOOMS.reduce((best, value) => (Math.abs(value - scale) < Math.abs(best - scale) ? value : best), 1 as (typeof ZOOMS)[number]) : zoom)
  const margins = layout.margins
  const lineValues = { page: 1, pages: '…', form: formName, controlNo: '0000' }

  return (
    <div className="flex h-full min-h-0">
      {/* Outline */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-gray-200 bg-white xl:flex" aria-label="Fields in this form">
        <div className="border-b border-gray-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-gray-900">Fields in this form</h2>
          <p className="text-xs text-gray-500">
            {view?.outline.length ?? 0} item{view?.outline.length === 1 ? '' : 's'} · {required} required
          </p>
        </div>
        <ol className="min-h-0 flex-1 overflow-y-auto p-2">
          {view?.outline.length ? (
            view.outline.map((item) => {
              const active = item.floating ? selectedFloating === item.floating : view.selected?.pos === item.pos
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (item.floating) {
                        setSelectedFloating(item.floating)
                        layerRef.current?.reveal(item.floating)
                      } else if (item.pos !== null && item.name === 'pricingTable' && editor) {
                        // Into the table's first cell (its properties follow the cursor)
                        setSelectedFloating(null)
                        editor.chain().focus().setTextSelection(item.pos + 4).scrollIntoView().run()
                      } else if (item.pos !== null) selectAt(item.pos)
                    }}
                    className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-gray-50', active && 'bg-green-50 text-green-800 hover:bg-green-50')}
                  >
                    <span
                      className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', item.name === 'token' ? 'bg-violet-400' : item.name === 'controlNo' ? 'bg-red-400' : item.staff ? 'bg-sky-400' : 'bg-green-500')}
                      aria-hidden="true"
                    />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {item.label}
                        {item.required && <span className="ml-0.5 text-red-600">*</span>}
                      </span>
                      <span className="block text-xs text-gray-400">
                        {item.detail}
                        {item.staff ? ' · property' : ''}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })
          ) : (
            <li className="px-2 py-6 text-center text-xs text-gray-400">Fields you add appear here.</li>
          )}
        </ol>
        <div className="space-y-1 border-t border-gray-100 px-4 py-3 text-[11px] text-gray-500">
          <p className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-green-500" /> Filled in by the tenant</p>
          <p className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-400" /> Filled in by the property</p>
          <p className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-400" /> Filled in automatically</p>
        </div>
      </aside>

      {/* Page */}
      <div className="flex min-w-0 flex-1 flex-col">
        {editor && view ? (
          <DocumentToolbar
            editor={editor}
            state={view.toolbar}
            layout={layout}
            disabled={off}
            uploading={uploading}
            onImage={onUploadImage ? () => fileInput.current?.click() : undefined}
            trailing={<PageSetupMenu page={page} onPageChange={onPageChange} layout={layout} legacy={legacy} onLayoutChange={setLayout} disabled={off} />}
          />
        ) : (
          <div className="h-11 border-b border-gray-200 bg-white" aria-hidden="true" />
        )}
        {editor && view?.toolbar.inTable && <TableToolbar editor={editor} state={view.toolbar} disabled={off} />}

        <div ref={canvas} className="doc-editor relative min-h-0 flex-1 overflow-auto bg-gray-100">
          <div className="flex min-h-full justify-center px-10 py-8">
            {/* The page is laid out at its printed size and scaled; the frame takes the scaled size (measured) */}
            <div style={{ width: pageWidth * scale, height: Math.max(pageHeight, pageBoxHeight) * scale }} className="shrink-0">
              <div
                ref={pageBox}
                className="doc-paper relative origin-top-left bg-white shadow-md ring-1 ring-gray-200"
                style={{
                  width: pageWidth,
                  minHeight: pageHeight,
                  transform: `scale(${scale})`,
                  padding: `${pt(margins.top)} ${pt(margins.right)} ${pt(margins.bottom)} ${pt(margins.left)}`,
                  ...(paperVars(layout) as React.CSSProperties),
                }}
              >
                {hasHeaderText(layout.header) && (
                  <HeaderFooterLine line={layout.header} values={lineValues} className="absolute" style={{ top: pt(headerTop(margins)), left: pt(margins.left), right: pt(margins.right) }} />
                )}
                <div
                  ref={setBox}
                  className="relative"
                  onDragOver={(event) => {
                    if (event.dataTransfer.types.includes(DROP_TYPE)) {
                      event.preventDefault()
                      event.dataTransfer.dropEffect = 'copy'
                    }
                  }}
                  onDrop={onPageDrop}
                >
                  <div className="opacity-80">
                    <PageLetterhead letterhead={letterhead} serial={page.serial} />
                  </div>
                  <EditorContent editor={editor} />
                  {editor && <TableHandles editor={editor} box={box} scale={scale} disabled={off} />}
                  {editor && view && (
                    <FloatingLayer
                      ref={layerRef}
                      editor={editor}
                      box={box}
                      scale={scale}
                      layout={layout}
                      pageHeight={paper.height}
                      items={floating}
                      selected={selectedFloating}
                      onSelect={setSelectedFloating}
                      disabled={off}
                    />
                  )}
                </div>
                {hasHeaderText(layout.footer) && (
                  <HeaderFooterLine line={layout.footer} values={lineValues} className="absolute" style={{ bottom: pt(footerBottom(margins)), left: pt(margins.left), right: pt(margins.right) }} />
                )}
              </div>
            </div>
          </div>
          {slash && slashItems.length > 0 && (
            <div className="absolute z-20 w-64 overflow-hidden rounded-lg border border-gray-200 bg-white py-1 shadow-lg" style={{ left: Math.max(8, slash.left), top: slash.top }} role="listbox" aria-label="Insert">
              {slashItems.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={index === slash.index}
                  className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm', index === slash.index ? 'bg-green-50 text-green-800' : 'text-gray-700 hover:bg-gray-50')}
                  onMouseDown={(event) => {
                    event.preventDefault()
                    runSlash(item)
                  }}
                >
                  <item.icon className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                  {item.label}
                  <span className="ml-auto text-[10px] uppercase text-gray-300">{item.group}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-200 bg-white px-3 py-1.5 text-xs text-gray-500">
          <span className="truncate">Type / to insert. Drag fields onto the page to place them anywhere. Drag the ⋮⋮ handle beside a block to move it.</span>
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Zoom">
            <button type="button" className="rounded p-1 hover:bg-gray-100 disabled:opacity-40" aria-label="Zoom out" disabled={zoomIndex <= 0 && zoom !== 'fit'} onClick={() => setZoom(ZOOMS[Math.max(0, zoomIndex - 1)])}>
              <ZoomOut className="h-4 w-4" />
            </button>
            <button type="button" className={cn('rounded px-2 py-0.5 hover:bg-gray-100', zoom === 'fit' && 'bg-gray-100 font-medium text-gray-800')} onClick={() => setZoom('fit')}>
              Fit
            </button>
            <span className="w-10 text-center tabular-nums">{Math.round(scale * 100)}%</span>
            <button type="button" className="rounded p-1 hover:bg-gray-100 disabled:opacity-40" aria-label="Zoom in" disabled={zoomIndex >= ZOOMS.length - 1 && zoom !== 'fit'} onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, zoomIndex + 1)])}>
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>
        </div>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={insertImage} />
      </div>

      {/* Panel */}
      <aside className="hidden w-80 shrink-0 flex-col border-l border-gray-200 bg-white md:flex" aria-label="Insert and properties">
        <div className="flex border-b border-gray-200" role="tablist">
          {(
            [
              ['fields', 'Fields'],
              ['blocks', 'Blocks'],
              ['properties', 'Properties'],
            ] as Array<[Tab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => chooseTab(id)}
              className={cn('flex flex-1 items-center justify-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium', tab === id ? 'border-green-600 text-green-700' : 'border-transparent text-gray-500 hover:text-gray-800')}
            >
              {id === 'properties' && <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />}
              {label}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'fields' && (
            <div className="space-y-5">
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Fillable fields</h3>
                <p className="mb-2 text-xs text-gray-400">Drag onto the page to place anywhere (<Move className="inline h-3 w-3" aria-label="free" />), or click to put in the text at the cursor.</p>
                <div className="space-y-1.5">
                  {fieldItems.map((item) => (
                    <PaletteButton key={item.id} id={item.id} label={item.label} icon={item.icon} hint={item.hint} free={Boolean(item.float)} disabled={off} onInsert={() => editor && item.run(editor)} />
                  ))}
                </div>
              </section>
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Merge fields</h3>
                <p className="mb-2 text-xs text-gray-400">Filled in automatically from the company profile, the person filling in or the work order.</p>
                <div className="space-y-1.5">
                  {PREFILL_BINDINGS.map((binding) => (
                    <PaletteButton key={binding} id={`token:${binding}`} label={PREFILL_LABELS[binding]} icon={Braces} hint="In text" disabled={off} onInsert={() => editor && insertToken(editor, binding)} />
                  ))}
                </div>
              </section>
            </div>
          )}
          {tab === 'blocks' && (
            <div className="space-y-5">
              {(['Text', 'Blocks'] as const).map((group) => (
                <section key={group}>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{group === 'Text' ? 'Text' : 'Layout'}</h3>
                  <div className="space-y-1.5">
                    {INSERT_ITEMS.filter((item) => item.group === group).map((item) => (
                      <PaletteButton key={item.id} id={item.id} label={item.label} icon={item.icon} disabled={off} onInsert={() => editor && item.run(editor)} />
                    ))}
                    {group === 'Blocks' && onUploadImage && (
                      <button
                        type="button"
                        disabled={off || uploading}
                        onClick={() => fileInput.current?.click()}
                        className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-left text-sm text-gray-800 hover:border-green-400 hover:bg-green-50 disabled:opacity-40"
                      >
                        <ImagePlus className="h-4 w-4 text-gray-500" aria-hidden="true" /> {uploading ? 'Uploading image…' : 'Image'}
                      </button>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}
          {tab === 'properties' &&
            (editor && floatingItem ? (
              <FieldProperties
                selected={{ name: 'floating', attrs: { ...floatingItem.attrs, kind: floatingItem.kind } }}
                targets={targets}
                onChange={updateFloating}
                onDelete={deleteFloating}
                onClose={() => {
                  setSelectedFloating(null)
                  editor.commands.focus()
                }}
                onConvert={floatToText}
                convertBlocked={floatingItem.kind === 'signature' && String(floatingItem.attrs.key).length > SIGNATURE_KEY_MAX ? 'Its key is too long for a signature block.' : undefined}
              />
            ) : editor && view?.selected ? (
              <FieldProperties
                selected={view.selected as SelectedNode}
                targets={targets}
                onChange={updateSelected}
                onDelete={deleteSelected}
                onClose={() => editor.chain().focus().setTextSelection(view.selected!.pos).run()}
                onConvert={view.selected.name === 'field' ? textToFloat : BLOCK_TO_FREE.has(view.selected.name) ? blockToFloat : undefined}
              />
            ) : editor && view?.pricing ? (
              <PricingProperties context={view.pricing} onSettings={updatePricing} onRow={updatePricingRow} onRole={setPricingRole} />
            ) : (
              <div className="py-10 text-center text-sm text-gray-400">
                <SlidersHorizontal className="mx-auto mb-2 h-6 w-6 text-gray-300" aria-hidden="true" />
                Click a field on the page to change its label, whether it is required, who fills it in and more.
              </div>
            ))}
        </div>
      </aside>
    </div>
  )
}
