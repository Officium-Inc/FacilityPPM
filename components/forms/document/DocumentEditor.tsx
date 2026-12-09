'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor, type JSONContent } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CalendarDays,
  CheckSquare,
  Clock,
  Columns2,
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
  Table2,
  TextCursorInput,
  ToggleLeft,
  Underline,
  Undo2,
  Braces,
  Ticket,
} from 'lucide-react'
import { INLINE_FIELD_LABELS, documentKeys, nextDocumentKey, type InlineFieldKind } from '@/lib/forms/document'
import { cn } from '@/lib/utils'
import FieldProperties, { type ConditionTarget, type SelectedNode } from './FieldProperties'
import { KEYED_NODES, documentEditorExtensions } from './nodes'

/**
 * The document form editor (D38): write the form as a document and drop fields into it — inline fields in the
 * text and in tables, long text, acknowledgements, signatures, repeating tables, merge fields, the control number.
 * Loaded only in the template editor, through next/dynamic. It produces Tiptap JSON; the server keeps only what
 * lib/forms/document.ts allows.
 */

interface Props {
  value: JSONContent
  onChange: (doc: JSONContent) => void
  /** Uploads an image and resolves to its URL (or null when the upload failed). */
  onUploadImage?: (file: File) => Promise<string | null>
  disabled?: boolean
}

const SELECTABLE = new Set([...KEYED_NODES, 'token', 'controlNo', 'image'])

interface InsertItem {
  id: string
  label: string
  group: 'Fields' | 'Blocks' | 'Text'
  icon: typeof Bold
  keywords: string
  run: (editor: Editor) => void
}

function newKey(editor: Editor) {
  return nextDocumentKey(documentKeys(editor.getJSON()))
}

/** Inserts a node and selects it, so its properties open. */
function insertAndSelect(editor: Editor, content: JSONContent) {
  const position = editor.state.selection.from
  editor.chain().focus().insertContent(content).run()
  // The new node starts where the cursor was (after a split paragraph for blocks)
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

const INSERT_ITEMS: InsertItem[] = [
  { id: 'text', label: 'Short text', group: 'Fields', icon: TextCursorInput, keywords: 'text input name', run: (editor) => inlineField('text', editor) },
  { id: 'number', label: 'Number', group: 'Fields', icon: Hash, keywords: 'number quantity amount', run: (editor) => inlineField('number', editor) },
  { id: 'date', label: 'Date', group: 'Fields', icon: CalendarDays, keywords: 'date day', run: (editor) => inlineField('date', editor) },
  { id: 'time', label: 'Time', group: 'Fields', icon: Clock, keywords: 'time hour', run: (editor) => inlineField('time', editor) },
  { id: 'datetime', label: 'Date and time', group: 'Fields', icon: CalendarDays, keywords: 'datetime when', run: (editor) => inlineField('datetime', editor) },
  { id: 'select', label: 'Choice', group: 'Fields', icon: ListChecks, keywords: 'choice select dropdown option', run: (editor) => inlineField('select', editor) },
  { id: 'yes_no', label: 'Yes / No', group: 'Fields', icon: ToggleLeft, keywords: 'yes no boolean', run: (editor) => inlineField('yes_no', editor) },
  {
    id: 'longText',
    label: 'Long text',
    group: 'Fields',
    icon: TextCursorInput,
    keywords: 'long text paragraph details description notes',
    run: (editor) => insertAndSelect(editor, { type: 'longText', attrs: { key: newKey(editor), label: 'Details', lines: 3 } }),
  },
  {
    id: 'acknowledgement',
    label: 'Acknowledgement',
    group: 'Fields',
    icon: CheckSquare,
    keywords: 'checkbox agree acknowledge undertaking',
    run: (editor) => insertAndSelect(editor, { type: 'acknowledgement', attrs: { key: newKey(editor), label: 'Acknowledgement', statement: 'I have read and agree to the rules.', required: true } }),
  },
  {
    id: 'signature',
    label: 'Signature',
    group: 'Fields',
    icon: PenLine,
    keywords: 'signature sign',
    run: (editor) => insertAndSelect(editor, { type: 'signatureBlock', attrs: { key: newKey(editor), label: 'Signature', required: true, withName: true, withDate: true } }),
  },
  {
    id: 'repeatingTable',
    label: 'Repeating table',
    group: 'Fields',
    icon: Rows3,
    keywords: 'items list rows personnel repeating table',
    run: (editor) => insertAndSelect(editor, { type: 'repeatingTable', attrs: { key: newKey(editor), label: 'Items', columns: [{ label: 'Description', type: 'text', required: true }, { label: 'Quantity', type: 'number' }], maxRows: 10, pdfRows: 5 } }),
  },
  { id: 'token', label: 'Merge field', group: 'Fields', icon: Braces, keywords: 'merge company name auto prefill', run: (editor) => insertAndSelect(editor, { type: 'token', attrs: { binding: 'company.name' } }) },
  { id: 'controlNo', label: 'Control number', group: 'Fields', icon: Ticket, keywords: 'control number serial', run: (editor) => insertAndSelect(editor, { type: 'controlNo' }) },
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
  { id: 'h1', label: 'Title', group: 'Text', icon: Heading1, keywords: 'title heading h1', run: (editor) => editor.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading', group: 'Text', icon: Heading2, keywords: 'heading section h2', run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Subheading', group: 'Text', icon: Heading3, keywords: 'subheading h3', run: (editor) => editor.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'bullets', label: 'Bulleted list', group: 'Text', icon: List, keywords: 'list bullets', run: (editor) => editor.chain().focus().toggleBulletList().run() },
  { id: 'numbers', label: 'Numbered list', group: 'Text', icon: ListOrdered, keywords: 'list numbers ordered', run: (editor) => editor.chain().focus().toggleOrderedList().run() },
]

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

interface SlashState {
  query: string
  from: number
  to: number
  left: number
  top: number
  index: number
}

export default function DocumentEditor({ value, onChange, onUploadImage, disabled }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [uploading, setUploading] = useState(false)
  const [slash, setSlash] = useState<SlashState | null>(null)
  const slashRef = useRef<SlashState | null>(null)
  slashRef.current = slash
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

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
      attributes: { class: 'min-h-[28rem] px-8 py-6 text-sm text-gray-800', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Form document' },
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
    },
    onUpdate: ({ editor: current }) => onChangeRef.current(current.getJSON()),
  })

  // The "/" menu: open while the text before the cursor ends with "/word"
  useEffect(() => {
    if (!editor) return
    const check = () => {
      const { selection } = editor.state
      if (!selection.empty || !frame.current) return setSlash(null)
      const { $from } = selection
      const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 40), $from.parentOffset, undefined, '￼')
      const match = /(?:^|\s)\/([a-z]*)$/i.exec(before)
      if (!match) return setSlash(null)
      const coords = editor.view.coordsAtPos($from.pos)
      const box = frame.current.getBoundingClientRect()
      const query = match[1]
      setSlash((current) => ({
        query,
        from: $from.pos - query.length - 1,
        to: $from.pos,
        left: coords.left - box.left,
        top: coords.bottom - box.top + 4,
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
      return {
        selected: node && SELECTABLE.has(node.type.name) ? { name: node.type.name, attrs: { ...node.attrs }, pos: selection.from } : null,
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

  /** Fields other than the selected one, for "required only when …". */
  const targets = useMemo<ConditionTarget[]>(() => {
    if (!editor || !view?.selected) return []
    const list: ConditionTarget[] = []
    editor.state.doc.descendants((node) => {
      if (!KEYED_NODES.has(node.type.name) || node.type.name === 'signatureBlock' || node.type.name === 'repeatingTable') return
      const kind = node.attrs.kind === 'yes_no' ? 'yes_no' : node.attrs.kind === 'select' ? 'select' : 'other'
      list.push({ key: String(node.attrs.key), label: String(node.attrs.label || node.attrs.key), kind, options: Array.isArray(node.attrs.options) ? node.attrs.options : [] })
    })
    return list
  }, [editor, view?.selected])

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

  async function insertImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || !editor || !onUploadImage) return
    setUploading(true)
    const url = await onUploadImage(file)
    setUploading(false)
    if (url) insertAndSelect(editor, { type: 'image', attrs: { src: url, alt: file.name.replace(/\.[^.]+$/, '') } })
  }

  const off = disabled || !editor
  const groups = (['Fields', 'Blocks'] as const).map((group) => ({ group, items: INSERT_ITEMS.filter((item) => item.group === group) }))

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-w-0 overflow-hidden rounded-xl border border-gray-300 bg-white">
        <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-gray-50 px-2 py-1.5" role="toolbar" aria-label="Formatting">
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
          <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 bg-white px-2 py-1 text-xs" role="toolbar" aria-label="Table">
            <span className="mr-1 font-medium text-gray-500">Table:</span>
            {[
              ['Row above', () => editor.chain().focus().addRowBefore().run()],
              ['Row below', () => editor.chain().focus().addRowAfter().run()],
              ['Column left', () => editor.chain().focus().addColumnBefore().run()],
              ['Column right', () => editor.chain().focus().addColumnAfter().run()],
              ['Header row', () => editor.chain().focus().toggleHeaderRow().run()],
              ['Delete row', () => editor.chain().focus().deleteRow().run()],
              ['Delete column', () => editor.chain().focus().deleteColumn().run()],
              ['Delete table', () => editor.chain().focus().deleteTable().run()],
            ].map(([label, run]) => (
              <button
                key={label as string}
                type="button"
                className={cn('rounded px-2 py-1 hover:bg-gray-100', (label as string).startsWith('Delete') ? 'text-red-600' : 'text-gray-700')}
                onMouseDown={(event) => event.preventDefault()}
                onClick={run as () => void}
              >
                {label as string}
              </button>
            ))}
          </div>
        )}
        <div ref={frame} className="doc-editor relative bg-gray-100 p-4">
          {/* The page */}
          <div className="mx-auto max-w-[52rem] rounded-sm bg-white shadow-sm ring-1 ring-gray-200">
            <EditorContent editor={editor} />
          </div>
          {slash && slashItems.length > 0 && (
            <div className="absolute z-20 w-60 overflow-hidden rounded-lg border border-gray-200 bg-white py-1 shadow-lg" style={{ left: Math.max(8, slash.left), top: slash.top }} role="listbox" aria-label="Insert">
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
        <p className="border-t border-gray-100 px-3 py-1.5 text-xs text-gray-400">Type / to insert a field or block. Click a field to change it.</p>
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={insertImage} />
      </div>

      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        {editor && view?.selected ? (
          <div className="rounded-xl border border-green-200 bg-white p-4">
            <FieldProperties
              selected={view.selected as SelectedNode}
              targets={targets}
              onChange={updateSelected}
              onDelete={deleteSelected}
              onClose={() => editor.chain().focus().setTextSelection(view.selected!.pos).run()}
            />
          </div>
        ) : (
          groups.map(({ group, items }) => (
            <div key={group} className="rounded-xl border border-gray-200 bg-white p-3">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{group === 'Fields' ? 'Insert a field' : 'Insert a block'}</h3>
              <div className="grid grid-cols-2 gap-1">
                {items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={off}
                    className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium text-gray-700 hover:bg-green-50 hover:text-green-800 disabled:opacity-40"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => editor && item.run(editor)}
                  >
                    <item.icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </div>
              {group === 'Fields' && (
                <p className="mt-2 text-[11px] leading-4 text-gray-400">A merge field prints the company&apos;s name, address or another detail, filled in automatically.</p>
              )}
            </div>
          ))
        )}
      </aside>
    </div>
  )
}
