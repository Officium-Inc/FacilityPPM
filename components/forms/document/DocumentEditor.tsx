'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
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
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  PenLine,
  Redo2,
  Rows3,
  ScissorsLineDashed,
  SlidersHorizontal,
  Table2,
  TextCursorInput,
  Ticket,
  ToggleLeft,
  Underline,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { PREFILL_LABELS, type BuilderPage } from '@/lib/forms/builder'
import { INLINE_FIELD_LABELS, documentKeys, nextDocumentKey, type InlineFieldKind } from '@/lib/forms/document'
import { PREFILL_BINDINGS, type PrefillBinding } from '@/lib/forms/schema'
import { cn } from '@/lib/utils'
import FieldProperties, { type ConditionTarget, type SelectedNode } from './FieldProperties'
import { KEYED_NODES, documentEditorExtensions } from './nodes'
import { PageLetterhead, paperSize, type DocumentLetterhead } from './PaperPage'

/**
 * The document form editor (D38), a full-screen workspace like PandaDoc's: an outline of the form's fields on the
 * left, the page itself in the middle (real paper size, under the property letterhead), and on the right the
 * fields and blocks to click or drag onto the page, and the properties of what is selected. Loaded only on the
 * template's editor page, through next/dynamic. It produces Tiptap JSON; the server keeps only what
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
  letterhead: DocumentLetterhead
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

const INSERT_ITEMS: InsertItem[] = [
  { id: 'text', label: 'Short text', group: 'Fields', icon: TextCursorInput, keywords: 'text input name', hint: 'In line', run: (editor) => inlineField('text', editor) },
  { id: 'number', label: 'Number', group: 'Fields', icon: Hash, keywords: 'number quantity amount', hint: 'In line', run: (editor) => inlineField('number', editor) },
  { id: 'date', label: 'Date', group: 'Fields', icon: CalendarDays, keywords: 'date day', hint: 'In line', run: (editor) => inlineField('date', editor) },
  { id: 'time', label: 'Time', group: 'Fields', icon: Clock, keywords: 'time hour', hint: 'In line', run: (editor) => inlineField('time', editor) },
  { id: 'datetime', label: 'Date and time', group: 'Fields', icon: CalendarDays, keywords: 'datetime when', hint: 'In line', run: (editor) => inlineField('datetime', editor) },
  { id: 'select', label: 'Choice', group: 'Fields', icon: ListChecks, keywords: 'choice select dropdown option', hint: 'In line', run: (editor) => inlineField('select', editor) },
  { id: 'yes_no', label: 'Yes / No', group: 'Fields', icon: ToggleLeft, keywords: 'yes no boolean', hint: 'In line', run: (editor) => inlineField('yes_no', editor) },
  {
    id: 'longText',
    label: 'Long text',
    group: 'Fields',
    icon: TextCursorInput,
    keywords: 'long text paragraph details description notes',
    hint: 'Block',
    run: (editor) => insertAndSelect(editor, { type: 'longText', attrs: { key: newKey(editor), label: 'Details', lines: 3 } }),
  },
  {
    id: 'acknowledgement',
    label: 'Acknowledgement',
    group: 'Fields',
    icon: CheckSquare,
    keywords: 'checkbox agree acknowledge undertaking',
    hint: 'Block',
    run: (editor) => insertAndSelect(editor, { type: 'acknowledgement', attrs: { key: newKey(editor), label: 'Acknowledgement', statement: 'I have read and agree to the rules.', required: true } }),
  },
  {
    id: 'signature',
    label: 'Signature',
    group: 'Fields',
    icon: PenLine,
    keywords: 'signature sign',
    hint: 'Block',
    run: (editor) => insertAndSelect(editor, { type: 'signatureBlock', attrs: { key: newKey(editor), label: 'Signature', required: true, withName: true, withDate: true } }),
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
  { id: 'token', label: 'Merge field', group: 'Fields', icon: Braces, keywords: 'merge company name auto prefill', run: (editor) => insertToken(editor, 'company.name') },
  { id: 'controlNo', label: 'Control number', group: 'Fields', icon: Ticket, keywords: 'control number serial', hint: 'In line', run: (editor) => insertAndSelect(editor, { type: 'controlNo' }) },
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

function ToolbarButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn('rounded-md p-1.5 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40', active && 'bg-green-50 text-green-700')}
    >
      {children}
    </button>
  )
}

const Divider = () => <span className="mx-1 h-5 w-px bg-gray-200" aria-hidden="true" />

/** A palette entry: click to insert at the cursor, or drag onto the page. */
function PaletteButton({ id, label, icon: Icon, hint, disabled, onInsert }: { id: string; label: string; icon: typeof Bold; hint?: string; disabled?: boolean; onInsert: () => void }) {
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
      title={`${label}: click to insert at the cursor, or drag onto the page`}
    >
      <Icon className="h-4 w-4 shrink-0 text-gray-500 group-hover:text-green-700" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="text-[10px] uppercase tracking-wide text-gray-300">{hint}</span>}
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
  pos: number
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
  token: 'Merge field',
  controlNo: 'Control number',
}

type Tab = 'fields' | 'blocks' | 'properties'

export default function DocumentEditor({ value, onChange, onUploadImage, disabled, page, letterhead }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const pageBox = useRef<HTMLDivElement>(null)
  const [pageBoxHeight, setPageBoxHeight] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const [tab, setTab] = useState<Tab>('fields')
  const lastPaletteTab = useRef<Tab>('fields')
  const [zoom, setZoom] = useState<'fit' | (typeof ZOOMS)[number]>('fit')
  const [canvasWidth, setCanvasWidth] = useState(0)
  const slashRef = useRef<SlashState | null>(null)
  slashRef.current = slash
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const dropRef = useRef<(id: string, pos: number) => void>(() => {})

  const { width: pageWidth, height: pageHeight } = paperSize(page)
  const fit = canvasWidth > 0 ? Math.min(1.25, Math.max(0.4, (canvasWidth - 64) / pageWidth)) : 1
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
    content: value,
    editorProps: {
      attributes: { class: 'min-h-[24rem] text-[15px] text-gray-800', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Form document' },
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
      // Fields and blocks dragged from the panel land where they are dropped
      handleDrop: (view, event) => {
        const id = event.dataTransfer?.getData(DROP_TYPE)
        if (!id) return false
        event.preventDefault()
        const target = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (target) dropRef.current(id, target.pos)
        return true
      },
    },
    onUpdate: ({ editor: current }) => onChangeRef.current(current.getJSON()),
  })

  dropRef.current = (id, pos) => {
    if (!editor) return
    const { state } = editor
    editor.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(Math.min(pos, state.doc.content.size)))))
    editor.commands.focus()
    if (id.startsWith('token:')) insertToken(editor, id.slice(6) as PrefillBinding)
    else ITEM_BY_ID.get(id)?.run(editor)
  }

  // Fit the page to the available width; follow the page's height as the document grows
  useEffect(() => {
    const element = canvas.current
    const box = pageBox.current
    if (!element || !box) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === element) setCanvasWidth(entry.contentRect.width)
        else setPageBoxHeight((entry.target as HTMLElement).offsetHeight)
      }
    })
    observer.observe(element)
    observer.observe(box)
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
      const box = frame.getBoundingClientRect()
      const query = match[1]
      setSlash((current) => ({
        query,
        from: $from.pos - query.length - 1,
        to: $from.pos,
        left: coords.left - box.left + frame.scrollLeft,
        top: coords.bottom - box.top + frame.scrollTop + 4,
        index: current && current.query === query ? current.index : 0,
      }))
    }
    editor.on('update', check)
    editor.on('selectionUpdate', check)
    return () => {
      editor.off('update', check)
      editor.off('selectionUpdate', check)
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
      const outline: OutlineItem[] = []
      current.state.doc.descendants((child, pos) => {
        const name = child.type.name
        if (!KEYED_NODES.has(name) && name !== 'token' && name !== 'controlNo') return
        outline.push({
          pos,
          name,
          label: name === 'token' ? PREFILL_LABELS[child.attrs.binding as PrefillBinding] ?? 'Merge field' : name === 'controlNo' ? 'Control number' : String(child.attrs.label || 'Field'),
          detail: name === 'field' ? INLINE_FIELD_LABELS[child.attrs.kind as InlineFieldKind] ?? 'Field' : OUTLINE_DETAIL[name] ?? name,
          required: child.attrs.required === true,
          staff: child.attrs.filledBy === 'staff',
        })
      })
      return {
        selected: node && SELECTABLE.has(node.type.name) ? { name: node.type.name, attrs: { ...node.attrs }, pos: selection.from } : null,
        outline,
        inTable: current.isActive('table'),
        active: {
          bold: current.isActive('bold'),
          italic: current.isActive('italic'),
          underline: current.isActive('underline'),
          h1: current.isActive('heading', { level: 1 }),
          h2: current.isActive('heading', { level: 2 }),
          h3: current.isActive('heading', { level: 3 }),
          bullets: current.isActive('bulletList'),
          numbers: current.isActive('orderedList'),
          center: current.isActive({ textAlign: 'center' }),
          right: current.isActive({ textAlign: 'right' }),
        },
        canUndo: current.can().undo(),
        canRedo: current.can().redo(),
      }
    },
  })

  // Selecting a field opens its properties; leaving it goes back to the palette
  const selectedPos = view?.selected?.pos ?? null
  useEffect(() => {
    if (selectedPos !== null) setTab('properties')
    else setTab((current) => (current === 'properties' ? lastPaletteTab.current : current))
  }, [selectedPos])

  /** Fields other than the selected one, for "required only when …". */
  const targets = useMemo<ConditionTarget[]>(() => {
    if (!editor || selectedPos === null) return []
    const list: ConditionTarget[] = []
    editor.state.doc.descendants((node) => {
      if (!KEYED_NODES.has(node.type.name) || node.type.name === 'signatureBlock' || node.type.name === 'repeatingTable') return
      const kind = node.attrs.kind === 'yes_no' ? 'yes_no' : node.attrs.kind === 'select' ? 'select' : 'other'
      list.push({ key: String(node.attrs.key), label: String(node.attrs.label || node.attrs.key), kind, options: Array.isArray(node.attrs.options) ? node.attrs.options : [] })
    })
    return list
  }, [editor, selectedPos])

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

  const selectAt = useCallback(
    (pos: number) => {
      if (!editor) return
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

  function chooseTab(next: Tab) {
    if (next !== 'properties') lastPaletteTab.current = next
    setTab(next)
  }

  const off = disabled || !editor
  const fieldItems = INSERT_ITEMS.filter((item) => item.group === 'Fields' && item.id !== 'token')
  const required = view?.outline.filter((item) => item.required).length ?? 0
  const zoomIndex = ZOOMS.indexOf(zoom === 'fit' ? (ZOOMS.reduce((best, value) => (Math.abs(value - scale) < Math.abs(best - scale) ? value : best), 1 as (typeof ZOOMS)[number])) : zoom)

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
            view.outline.map((item) => (
              <li key={item.pos}>
                <button
                  type="button"
                  onClick={() => selectAt(item.pos)}
                  className={cn('flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-gray-50', view.selected?.pos === item.pos && 'bg-green-50 text-green-800 hover:bg-green-50')}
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
            ))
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
        <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-white px-3 py-1.5" role="toolbar" aria-label="Formatting">
          {editor && view ? (
            <>
              <ToolbarButton label="Title" active={view.active.h1} disabled={off} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
                <Heading1 className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Heading" active={view.active.h2} disabled={off} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
                <Heading2 className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Subheading" active={view.active.h3} disabled={off} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
                <Heading3 className="h-4 w-4" />
              </ToolbarButton>
              <Divider />
              <ToolbarButton label="Bold" active={view.active.bold} disabled={off} onClick={() => editor.chain().focus().toggleBold().run()}>
                <Bold className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Italic" active={view.active.italic} disabled={off} onClick={() => editor.chain().focus().toggleItalic().run()}>
                <Italic className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Underline" active={view.active.underline} disabled={off} onClick={() => editor.chain().focus().toggleUnderline().run()}>
                <Underline className="h-4 w-4" />
              </ToolbarButton>
              <Divider />
              <ToolbarButton label="Align left" active={!view.active.center && !view.active.right} disabled={off} onClick={() => editor.chain().focus().setTextAlign('left').run()}>
                <AlignLeft className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Center" active={view.active.center} disabled={off} onClick={() => editor.chain().focus().setTextAlign('center').run()}>
                <AlignCenter className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Align right" active={view.active.right} disabled={off} onClick={() => editor.chain().focus().setTextAlign('right').run()}>
                <AlignRight className="h-4 w-4" />
              </ToolbarButton>
              <Divider />
              <ToolbarButton label="Bulleted list" active={view.active.bullets} disabled={off} onClick={() => editor.chain().focus().toggleBulletList().run()}>
                <List className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Numbered list" active={view.active.numbers} disabled={off} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
                <ListOrdered className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Table" disabled={off} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
                <Table2 className="h-4 w-4" />
              </ToolbarButton>
              {onUploadImage && (
                <ToolbarButton label={uploading ? 'Uploading image…' : 'Image'} disabled={off || uploading} onClick={() => fileInput.current?.click()}>
                  <ImagePlus className="h-4 w-4" />
                </ToolbarButton>
              )}
              <Divider />
              <ToolbarButton label="Undo" disabled={off || !view.canUndo} onClick={() => editor.chain().focus().undo().run()}>
                <Undo2 className="h-4 w-4" />
              </ToolbarButton>
              <ToolbarButton label="Redo" disabled={off || !view.canRedo} onClick={() => editor.chain().focus().redo().run()}>
                <Redo2 className="h-4 w-4" />
              </ToolbarButton>
            </>
          ) : (
            <div className="h-7" aria-hidden="true" />
          )}
        </div>
        {editor && view?.inTable && (
          <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 bg-white px-3 py-1 text-xs" role="toolbar" aria-label="Table">
            <span className="mr-1 font-medium text-gray-500">Table:</span>
            {(
              [
                ['Row above', () => editor.chain().focus().addRowBefore().run()],
                ['Row below', () => editor.chain().focus().addRowAfter().run()],
                ['Column left', () => editor.chain().focus().addColumnBefore().run()],
                ['Column right', () => editor.chain().focus().addColumnAfter().run()],
                ['Header row', () => editor.chain().focus().toggleHeaderRow().run()],
                ['Delete row', () => editor.chain().focus().deleteRow().run()],
                ['Delete column', () => editor.chain().focus().deleteColumn().run()],
                ['Delete table', () => editor.chain().focus().deleteTable().run()],
              ] as Array<[string, () => void]>
            ).map(([label, run]) => (
              <button
                key={label}
                type="button"
                className={cn('rounded px-2 py-1 hover:bg-gray-100', label.startsWith('Delete') ? 'text-red-600' : 'text-gray-700')}
                onMouseDown={(event) => event.preventDefault()}
                onClick={run}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div ref={canvas} className="doc-editor relative min-h-0 flex-1 overflow-auto bg-gray-100">
          <div className="flex min-h-full justify-center px-8 py-8">
            {/* The page is laid out at its printed size and scaled; the frame takes the scaled size (measured) */}
            <div style={{ width: pageWidth * scale, height: Math.max(pageHeight, pageBoxHeight) * scale }} className="shrink-0 overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-gray-200">
              <div ref={pageBox} className="origin-top-left" style={{ width: pageWidth, minHeight: pageHeight, transform: `scale(${scale})` }}>
                <div className="opacity-80">
                  <PageLetterhead letterhead={letterhead} serial={page.serial} />
                </div>
                <div className="px-14 pb-16 pt-6">
                  <EditorContent editor={editor} />
                </div>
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
          <span className="truncate">Type / to insert. Drag fields from the panel onto the page. Click a field to change it.</span>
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
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Fillable fields</h3>
                <div className="space-y-1.5">
                  {fieldItems.map((item) => (
                    <PaletteButton key={item.id} id={item.id} label={item.label} icon={item.icon} hint={item.hint} disabled={off} onInsert={() => editor && item.run(editor)} />
                  ))}
                </div>
              </section>
              <section>
                <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">Merge fields</h3>
                <p className="mb-2 text-xs text-gray-400">Filled in automatically from the company profile, the person filling in or the work order.</p>
                <div className="space-y-1.5">
                  {PREFILL_BINDINGS.map((binding) => (
                    <PaletteButton key={binding} id={`token:${binding}`} label={PREFILL_LABELS[binding]} icon={Braces} disabled={off} onInsert={() => editor && insertToken(editor, binding)} />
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
            (editor && view?.selected ? (
              <FieldProperties
                selected={view.selected as SelectedNode}
                targets={targets}
                onChange={updateSelected}
                onDelete={deleteSelected}
                onClose={() => editor.chain().focus().setTextSelection(view.selected!.pos).run()}
              />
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
