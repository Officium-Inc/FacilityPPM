'use client'

import { useState } from 'react'
import type { Editor } from '@tiptap/react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  ChevronDown,
  Eraser,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table2,
  Underline,
  Undo2,
} from 'lucide-react'
import type { DocAlign } from '@/lib/forms/document'
import {
  CELL_COLORS,
  FONTS,
  FONT_SIZES,
  HIGHLIGHT_COLORS,
  LINE_HEIGHTS,
  SPACING_STEPS,
  TEXT_COLORS,
  headingSize,
  parseFontSize,
  type DocumentLayout,
} from '@/lib/forms/document-style'
import { cn } from '@/lib/utils'
import { setBlockFormat, shiftIndent } from './nodes'

/**
 * The formatting toolbar of the document form editor (D38): paragraph style, font, size, bold/italic/underline/
 * strikethrough, superscript/subscript, colours, alignment, lists, indent, line spacing; and the table toolbar
 * (rows, columns, merge/split, cell colour, borders). Fonts and sizes are the ones the PDF prints with.
 */

export interface ToolbarState {
  marks: Record<'bold' | 'italic' | 'underline' | 'strike' | 'superscript' | 'subscript' | 'bullets' | 'numbers', boolean>
  style: 'p' | 'h1' | 'h2' | 'h3'
  align: DocAlign
  fontFamily: string | null
  fontSize: string | null
  color: string | null
  highlight: string | null
  block: { lineHeight: number | null; spaceBefore: number | null; spaceAfter: number | null; indent: number }
  inTable: boolean
  cellBackground: string | null
  tableBorders: boolean
  /** The table's width in percent of the line (null: full width) and its position. */
  tableWidth: number | null
  tableAlign: 'left' | 'center' | 'right'
  /** Whether a row of the table has a height of its own. */
  tableRowHeights: boolean
  canMerge: boolean
  canSplit: boolean
  canUndo: boolean
  canRedo: boolean
}

/** The table the cursor is in (the innermost), with its position. */
export function currentTable(editor: Editor) {
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth)
    if (node.type.name === 'table') return { node, pos: $from.before(depth) }
  }
  return null
}

/** Clears the heights of a table's rows (they take the height their text needs). */
function autoRowHeights(editor: Editor) {
  const table = currentTable(editor)
  if (!table) return
  const tr = editor.state.tr
  table.node.forEach((row, offset) => {
    if (row.attrs.height) tr.setNodeMarkup(table.pos + 1 + offset, undefined, { ...row.attrs, height: null })
  })
  if (tr.docChanged) editor.view.dispatch(tr)
}

/** The toolbar state of the current selection. */
export function toolbarState(editor: Editor): ToolbarState {
  const { $from } = editor.state.selection
  const parent = $from.parent
  const formatted = parent.type.name === 'paragraph' || parent.type.name === 'heading'
  const textStyle = editor.getAttributes('textStyle')
  const highlight = editor.isActive('highlight') ? (editor.getAttributes('highlight').color as string | null) ?? HIGHLIGHT_COLORS[0] : null
  const cell = editor.isActive('tableHeader') ? editor.getAttributes('tableHeader') : editor.getAttributes('tableCell')
  const align = (formatted && typeof parent.attrs.textAlign === 'string' ? parent.attrs.textAlign : 'left') as DocAlign
  const table = currentTable(editor)
  let rowHeights = false
  table?.node.forEach((row) => {
    if (row.attrs.height) rowHeights = true
  })
  return {
    marks: {
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      superscript: editor.isActive('superscript'),
      subscript: editor.isActive('subscript'),
      bullets: editor.isActive('bulletList'),
      numbers: editor.isActive('orderedList'),
    },
    style: editor.isActive('heading', { level: 1 }) ? 'h1' : editor.isActive('heading', { level: 2 }) ? 'h2' : editor.isActive('heading', { level: 3 }) ? 'h3' : 'p',
    align,
    fontFamily: typeof textStyle.fontFamily === 'string' ? textStyle.fontFamily : null,
    fontSize: typeof textStyle.fontSize === 'string' ? textStyle.fontSize : null,
    color: typeof textStyle.color === 'string' ? textStyle.color : null,
    highlight,
    block: {
      lineHeight: formatted && typeof parent.attrs.lineHeight === 'number' ? parent.attrs.lineHeight : null,
      spaceBefore: formatted && typeof parent.attrs.spaceBefore === 'number' ? parent.attrs.spaceBefore : null,
      spaceAfter: formatted && typeof parent.attrs.spaceAfter === 'number' ? parent.attrs.spaceAfter : null,
      indent: formatted ? Number(parent.attrs.indent) || 0 : 0,
    },
    inTable: editor.isActive('table'),
    cellBackground: typeof cell.background === 'string' ? cell.background : null,
    tableBorders: editor.getAttributes('table').borders !== 'none',
    tableWidth: typeof table?.node.attrs.width === 'number' && table.node.attrs.width < 100 ? table.node.attrs.width : null,
    tableAlign: table?.node.attrs.align === 'center' || table?.node.attrs.align === 'right' ? table.node.attrs.align : 'left',
    tableRowHeights: rowHeights,
    canMerge: editor.can().mergeCells(),
    canSplit: editor.can().splitCell(),
    canUndo: editor.can().undo(),
    canRedo: editor.can().redo(),
  }
}

export function ToolbarButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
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

export const ToolbarDivider = () => <span className="mx-1 h-5 w-px shrink-0 bg-gray-200" aria-hidden="true" />

/** A toolbar button that opens a small panel (colours, spacing, page setup). */
export function ToolbarMenu({
  label,
  button,
  disabled,
  width = 220,
  align = 'left',
  children,
}: {
  label: string
  button: React.ReactNode
  disabled?: boolean
  width?: number
  align?: 'left' | 'right'
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative">
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
        className={cn('flex items-center gap-0.5 rounded-md p-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40', open && 'bg-gray-100')}
      >
        {button}
        <ChevronDown className="h-3 w-3" aria-hidden="true" />
      </button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Close" onClick={() => setOpen(false)} />
          <div
            className={cn('absolute top-full z-40 mt-1 rounded-lg border border-gray-200 bg-white p-3 text-sm shadow-lg', align === 'right' ? 'right-0' : 'left-0')}
            style={{ width }}
            role="dialog"
            aria-label={label}
          >
            {children(() => setOpen(false))}
          </div>
        </>
      )}
    </div>
  )
}

function Swatches({ colors, value, onPick, none }: { colors: readonly string[]; value: string | null; onPick: (color: string | null) => void; none: string }) {
  return (
    <div className="space-y-2">
      <button type="button" className="w-full rounded-md border border-gray-200 px-2 py-1 text-left text-xs text-gray-700 hover:bg-gray-50" onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(null)}>
        {none}
      </button>
      <div className="grid grid-cols-8 gap-1">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            title={color}
            aria-label={color}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(color)}
            className={cn('h-5 w-5 rounded border border-black/10', value === color && 'ring-2 ring-green-600 ring-offset-1')}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  )
}

const SELECT = 'h-8 rounded-md border border-gray-200 bg-white px-1.5 text-sm text-gray-800 hover:border-gray-300 focus:outline-none focus:ring-2 focus:ring-green-500 disabled:opacity-40'

/** The sizes offered, plus the current one when it is not in the list. */
function sizesWith(current: number) {
  const sizes: number[] = [...FONT_SIZES]
  if (!sizes.includes(current)) sizes.push(current)
  return sizes.sort((a, b) => a - b)
}

export function DocumentToolbar({
  editor,
  state,
  layout,
  disabled,
  uploading,
  onImage,
  trailing,
}: {
  editor: Editor
  state: ToolbarState
  layout: DocumentLayout
  disabled?: boolean
  uploading?: boolean
  onImage?: () => void
  /** Extra buttons at the end (page setup). */
  trailing?: React.ReactNode
}) {
  const chain = () => editor.chain().focus()
  const baseSize = state.style === 'p' ? layout.fontSize : headingSize(layout, Number(state.style.slice(1)) as 1 | 2 | 3)
  const size = parseFontSize(state.fontSize) ?? baseSize
  const family = state.fontFamily ?? layout.font
  const sizes = sizesWith(size)

  function setSize(next: number) {
    if (next === baseSize) chain().unsetFontSize().run()
    else chain().setFontSize(`${next}pt`).run()
  }

  function stepSize(direction: 1 | -1) {
    const list = sizesWith(size)
    const index = list.indexOf(size)
    const next = list[Math.min(list.length - 1, Math.max(0, index + direction))]
    if (next !== size) setSize(next)
  }

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-gray-200 bg-white px-3 py-1.5" role="toolbar" aria-label="Formatting">
      <ToolbarButton label="Undo (Ctrl+Z)" disabled={disabled || !state.canUndo} onClick={() => chain().undo().run()}>
        <Undo2 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Redo (Ctrl+Y)" disabled={disabled || !state.canRedo} onClick={() => chain().redo().run()}>
        <Redo2 className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarDivider />

      <select
        className={cn(SELECT, 'w-[7.5rem]')}
        aria-label="Paragraph style"
        title="Paragraph style"
        value={state.style}
        disabled={disabled}
        onChange={(event) => {
          const next = event.target.value
          if (next === 'p') chain().setParagraph().run()
          else chain().setHeading({ level: Number(next.slice(1)) as 1 | 2 | 3 }).run()
        }}
      >
        <option value="p">Normal text</option>
        <option value="h1">Title</option>
        <option value="h2">Heading</option>
        <option value="h3">Subheading</option>
      </select>
      <select
        className={cn(SELECT, 'ml-1 w-[8.5rem]')}
        aria-label="Font"
        title="Font"
        value={family}
        disabled={disabled}
        style={{ fontFamily: `'${family}'` }}
        onChange={(event) => {
          const next = event.target.value
          if (next === layout.font) chain().unsetFontFamily().run()
          else chain().setFontFamily(next).run()
        }}
      >
        {FONTS.map((font) => (
          <option key={font.family} value={font.family} style={{ fontFamily: `'${font.family}'` }}>
            {font.family} ({font.like})
          </option>
        ))}
      </select>
      <select className={cn(SELECT, 'ml-1 w-[4.25rem]')} aria-label="Font size" title="Font size (pt)" value={size} disabled={disabled} onChange={(event) => setSize(Number(event.target.value))}>
        {sizes.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <ToolbarButton label="Larger text" disabled={disabled} onClick={() => stepSize(1)}>
        <span className="block h-4 w-4 text-center text-[11px] font-bold leading-4">A+</span>
      </ToolbarButton>
      <ToolbarButton label="Smaller text" disabled={disabled} onClick={() => stepSize(-1)}>
        <span className="block h-4 w-4 text-center text-[11px] font-bold leading-4">A-</span>
      </ToolbarButton>
      <ToolbarDivider />

      <ToolbarButton label="Bold (Ctrl+B)" active={state.marks.bold} disabled={disabled} onClick={() => chain().toggleBold().run()}>
        <Bold className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Italic (Ctrl+I)" active={state.marks.italic} disabled={disabled} onClick={() => chain().toggleItalic().run()}>
        <Italic className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Underline (Ctrl+U)" active={state.marks.underline} disabled={disabled} onClick={() => chain().toggleUnderline().run()}>
        <Underline className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Strikethrough" active={state.marks.strike} disabled={disabled} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Superscript" active={state.marks.superscript} disabled={disabled} onClick={() => chain().unsetSubscript().toggleSuperscript().run()}>
        <SuperscriptIcon className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Subscript" active={state.marks.subscript} disabled={disabled} onClick={() => chain().unsetSuperscript().toggleSubscript().run()}>
        <SubscriptIcon className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarMenu
        label="Text colour"
        disabled={disabled}
        button={
          <span className="flex flex-col items-center">
            <Baseline className="h-4 w-4" />
            <span className="-mt-0.5 h-1 w-4 rounded-sm" style={{ backgroundColor: state.color ?? '#111827' }} />
          </span>
        }
      >
        {(close) => (
          <div className="space-y-2">
            <Swatches
              colors={TEXT_COLORS}
              value={state.color}
              none="Automatic (black)"
              onPick={(color) => {
                if (color) chain().setColor(color).run()
                else chain().unsetColor().run()
                close()
              }}
            />
            <label className="flex items-center justify-between gap-2 text-xs text-gray-600">
              Other colour
              <input type="color" className="h-6 w-10 cursor-pointer rounded border border-gray-200" value={state.color ?? '#111827'} onChange={(event) => chain().setColor(event.target.value).run()} />
            </label>
          </div>
        )}
      </ToolbarMenu>
      <ToolbarMenu
        label="Highlight"
        disabled={disabled}
        button={
          <span className="flex flex-col items-center">
            <Highlighter className="h-4 w-4" />
            <span className="-mt-0.5 h-1 w-4 rounded-sm" style={{ backgroundColor: state.highlight ?? 'transparent' }} />
          </span>
        }
      >
        {(close) => (
          <Swatches
            colors={HIGHLIGHT_COLORS}
            value={state.highlight}
            none="No highlight"
            onPick={(color) => {
              if (color) chain().setHighlight({ color }).run()
              else chain().unsetHighlight().run()
              close()
            }}
          />
        )}
      </ToolbarMenu>
      <ToolbarDivider />

      {(
        [
          ['left', 'Align left', AlignLeft],
          ['center', 'Center', AlignCenter],
          ['right', 'Align right', AlignRight],
          ['justify', 'Justify', AlignJustify],
        ] as const
      ).map(([value, label, Icon]) => (
        <ToolbarButton key={value} label={label} active={state.align === value} disabled={disabled} onClick={() => chain().setTextAlign(value).run()}>
          <Icon className="h-4 w-4" />
        </ToolbarButton>
      ))}
      <ToolbarDivider />

      <ToolbarButton label="Bulleted list" active={state.marks.bullets} disabled={disabled} onClick={() => chain().toggleBulletList().run()}>
        <List className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Numbered list" active={state.marks.numbers} disabled={disabled} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Decrease indent (Shift+Tab)" disabled={disabled || (state.block.indent === 0 && !state.marks.bullets && !state.marks.numbers)} onClick={() => (state.marks.bullets || state.marks.numbers ? chain().liftListItem('listItem').run() : shiftIndent(editor, -1))}>
        <IndentDecrease className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarButton label="Increase indent (Tab)" disabled={disabled} onClick={() => (state.marks.bullets || state.marks.numbers ? chain().sinkListItem('listItem').run() : shiftIndent(editor, 1))}>
        <IndentIncrease className="h-4 w-4" />
      </ToolbarButton>
      <ToolbarMenu label="Line and paragraph spacing" disabled={disabled} width={240} button={<span className="block w-4 text-center text-[11px] font-semibold leading-4">↕</span>}>
        {(close) => (
          <div className="space-y-3">
            <div>
              <p className="mb-1 text-xs font-medium text-gray-500">Line spacing</p>
              <div className="grid grid-cols-4 gap-1">
                {LINE_HEIGHTS.map((value) => {
                  const current = (state.block.lineHeight ?? layout.lineHeight) === value
                  return (
                    <button
                      key={value}
                      type="button"
                      className={cn('rounded-md border px-2 py-1 text-xs', current ? 'border-green-600 bg-green-50 text-green-800' : 'border-gray-200 hover:bg-gray-50')}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setBlockFormat(editor, { lineHeight: value === layout.lineHeight ? null : value })
                        close()
                      }}
                    >
                      {value}
                    </button>
                  )
                })}
              </div>
            </div>
            {(['spaceBefore', 'spaceAfter'] as const).map((side) => (
              <label key={side} className="flex items-center justify-between gap-2 text-xs text-gray-600">
                {side === 'spaceBefore' ? 'Space before (pt)' : 'Space after (pt)'}
                <select
                  className={cn(SELECT, 'h-7 w-20 text-xs')}
                  value={state.block[side] ?? ''}
                  onChange={(event) => setBlockFormat(editor, { [side]: event.target.value === '' ? null : Number(event.target.value) })}
                >
                  <option value="">Default</option>
                  {SPACING_STEPS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </ToolbarMenu>
      <ToolbarDivider />

      <ToolbarButton label="Insert table" disabled={disabled} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
        <Table2 className="h-4 w-4" />
      </ToolbarButton>
      {onImage && (
        <ToolbarButton label={uploading ? 'Uploading image…' : 'Insert image'} disabled={disabled || uploading} onClick={onImage}>
          <ImagePlus className="h-4 w-4" />
        </ToolbarButton>
      )}
      <ToolbarButton
        label="Clear formatting"
        disabled={disabled}
        onClick={() => {
          chain().unsetAllMarks().run()
          setBlockFormat(editor, { lineHeight: null, spaceBefore: null, spaceAfter: null, indent: null })
        }}
      >
        <Eraser className="h-4 w-4" />
      </ToolbarButton>
      {trailing && (
        <>
          <span className="flex-1" />
          {trailing}
        </>
      )}
    </div>
  )
}

/** The table toolbar, shown while the cursor is in a table. */
export function TableToolbar({ editor, state, disabled }: { editor: Editor; state: ToolbarState; disabled?: boolean }) {
  const chain = () => editor.chain().focus()
  const action = (label: string, run: () => void, options: { danger?: boolean; disabled?: boolean } = {}) => (
    <button
      key={label}
      type="button"
      disabled={disabled || options.disabled}
      className={cn('rounded px-2 py-1 hover:bg-gray-100 disabled:opacity-40', options.danger ? 'text-red-600' : 'text-gray-700')}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      {label}
    </button>
  )
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-gray-200 bg-white px-3 py-1 text-xs" role="toolbar" aria-label="Table">
      <span className="mr-1 font-medium text-gray-500">Table:</span>
      {action('Row above', () => chain().addRowBefore().run())}
      {action('Row below', () => chain().addRowAfter().run())}
      {action('Column left', () => chain().addColumnBefore().run())}
      {action('Column right', () => chain().addColumnAfter().run())}
      <ToolbarDivider />
      {action('Merge cells', () => chain().mergeCells().run(), { disabled: !state.canMerge })}
      {action('Split cell', () => chain().splitCell().run(), { disabled: !state.canSplit })}
      {action('Header row', () => chain().toggleHeaderRow().run())}
      {action('Header column', () => chain().toggleHeaderColumn().run())}
      <ToolbarMenu label="Cell colour" disabled={disabled} width={200} button={<span className="flex items-center gap-1 px-0.5 text-gray-700">Cell colour <span className="h-3 w-3 rounded-sm border border-black/10" style={{ backgroundColor: state.cellBackground ?? '#ffffff' }} /></span>}>
        {(close) => (
          <Swatches
            colors={CELL_COLORS}
            value={state.cellBackground}
            none="No colour"
            onPick={(color) => {
              chain().setCellAttribute('background', color).run()
              close()
            }}
          />
        )}
      </ToolbarMenu>
      {action(state.tableBorders ? 'Hide borders' : 'Show borders', () => chain().updateAttributes('table', { borders: state.tableBorders ? 'none' : null }).run())}
      <ToolbarDivider />
      <span className="text-gray-400" title="Drag the table's edge or corner to resize it, or the line under a row to change its height">
        {state.tableWidth ? `${state.tableWidth}% wide` : 'Full width'}
      </span>
      {(
        [
          ['left', 'Left', AlignLeft],
          ['center', 'Centre', AlignCenter],
          ['right', 'Right', AlignRight],
        ] as const
      ).map(([value, label, Icon]) => (
        <ToolbarButton
          key={value}
          label={`Table on the ${value === 'center' ? 'centre' : value}${state.tableWidth ? '' : ' (make it narrower first)'}`}
          active={Boolean(state.tableWidth) && state.tableAlign === value}
          disabled={disabled || !state.tableWidth}
          onClick={() => chain().updateAttributes('table', { align: value === 'left' ? null : value }).run()}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only">{label}</span>
        </ToolbarButton>
      ))}
      {action('Full width', () => chain().updateAttributes('table', { width: null, align: null }).run(), { disabled: !state.tableWidth })}
      {action('Auto row heights', () => autoRowHeights(editor), { disabled: !state.tableRowHeights })}
      <ToolbarDivider />
      {action('Delete row', () => chain().deleteRow().run(), { danger: true })}
      {action('Delete column', () => chain().deleteColumn().run(), { danger: true })}
      {action('Delete table', () => chain().deleteTable().run(), { danger: true })}
    </div>
  )
}
