'use client'

import { useCallback, useEffect, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { PX_PER_PT, TABLE_SIZE } from '@/lib/forms/document-style'
import { cn } from '@/lib/utils'

/**
 * Handles to size the tables of the document form editor by dragging (D38), drawn over the page while the pointer is
 * over a table: its side edge (width, in percent of the line), its bottom-right corner (width, and every row taller
 * or shorter by the same factor) and the line under each row (that row's height, in pt). While dragging, a dashed
 * outline shows the new size and nothing in the document changes; letting go is one change (one undo step).
 * Double-click the edge for full width, a row line for the height its text needs. Positions are measured from the
 * page's content box and pointer movement is divided by the zoom.
 */

interface RowBox {
  pos: number
  top: number
  bottom: number
}

interface TableBox {
  pos: number
  left: number
  top: number
  width: number
  height: number
  /** Width of the line the table sits in (the page, or its column). */
  line: number
  lineLeft: number
  align: 'left' | 'center' | 'right'
  rows: RowBox[]
}

type DragKind = { type: 'width' } | { type: 'corner' } | { type: 'row'; index: number }

interface Preview {
  left: number
  top: number
  width: number
  height: number
  /** A row line (row drags): its y. */
  line?: number
  label: string
}

interface Props {
  editor: Editor
  /** The page's content box, which this layer covers. */
  box: HTMLDivElement | null
  scale: number
  disabled?: boolean
}

const EDGE = 6
const HOVER_MARGIN = 10

function widthPercent(width: number, line: number) {
  return Math.min(TABLE_SIZE.width.max, Math.max(TABLE_SIZE.width.min, Math.round((width / Math.max(1, line)) * 100)))
}

function rowPt(height: number) {
  return Math.min(TABLE_SIZE.rowHeight.max, Math.max(TABLE_SIZE.rowHeight.min, Math.round((height / PX_PER_PT) * 2) / 2))
}

export default function TableHandles({ editor, box, scale, disabled }: Props) {
  const [tables, setTables] = useState<TableBox[]>([])
  const [hover, setHover] = useState<number | null>(null)
  const [drag, setDrag] = useState<{ table: number; preview: Preview } | null>(null)

  // ── Measuring ───────────────────────────────────────────────────────────
  const measure = useCallback(() => {
    if (!box || editor.isDestroyed) return
    const boxRect = box.getBoundingClientRect()
    const next: TableBox[] = []
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'table') return true
      const wrapper = editor.view.nodeDOM(pos)
      if (!(wrapper instanceof HTMLElement)) return false
      // The wrapper gives the width (a pricing table's also holds its totals); the table gives the height
      const wrapperRect = wrapper.getBoundingClientRect()
      const tableRect = (wrapper.querySelector('table') ?? wrapper).getBoundingClientRect()
      const rect = { left: wrapperRect.left, width: wrapperRect.width, top: tableRect.top, height: tableRect.height }
      const parent = wrapper.parentElement
      const parentRect = parent?.getBoundingClientRect() ?? rect
      const rows: RowBox[] = []
      node.forEach((row, offset) => {
        const element = editor.view.nodeDOM(pos + 1 + offset)
        if (element instanceof HTMLElement) {
          const rowRect = element.getBoundingClientRect()
          rows.push({ pos: pos + 1 + offset, top: (rowRect.top - boxRect.top) / scale, bottom: (rowRect.bottom - boxRect.top) / scale })
        }
      })
      next.push({
        pos,
        left: (rect.left - boxRect.left) / scale,
        top: (rect.top - boxRect.top) / scale,
        width: rect.width / scale,
        height: rect.height / scale,
        // clientWidth is before zoom (the page is scaled with a transform)
        line: parent ? parent.clientWidth : rect.width / scale,
        lineLeft: (parentRect.left - boxRect.left) / scale,
        align: node.attrs.align === 'center' || node.attrs.align === 'right' ? node.attrs.align : 'left',
        rows,
      })
      return false
    })
    setTables(next)
  }, [box, editor, scale])

  useEffect(() => {
    if (!box) return
    let frame = 0
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    schedule()
    editor.on('transaction', schedule)
    const observer = new ResizeObserver(schedule)
    observer.observe(box)
    void document.fonts?.ready.then(schedule)
    return () => {
      cancelAnimationFrame(frame)
      editor.off('transaction', schedule)
      observer.disconnect()
    }
  }, [box, editor, measure])

  // ── Which table the pointer is over ─────────────────────────────────────
  useEffect(() => {
    if (!box) return
    const onMove = (event: MouseEvent) => {
      if (drag) return
      const rect = box.getBoundingClientRect()
      const x = (event.clientX - rect.left) / scale
      const y = (event.clientY - rect.top) / scale
      // The innermost table under the pointer (tables come outer first)
      let found: number | null = null
      tables.forEach((table, index) => {
        if (x >= table.left - HOVER_MARGIN && x <= table.left + table.width + HOVER_MARGIN && y >= table.top - HOVER_MARGIN && y <= table.top + table.height + HOVER_MARGIN) found = index
      })
      setHover(found)
    }
    const onLeave = () => {
      if (!drag) setHover(null)
    }
    box.addEventListener('mousemove', onMove)
    box.addEventListener('mouseleave', onLeave)
    return () => {
      box.removeEventListener('mousemove', onMove)
      box.removeEventListener('mouseleave', onLeave)
    }
  }, [box, drag, scale, tables])

  // ── Dragging ────────────────────────────────────────────────────────────
  function commit(table: TableBox, width: number | null, heights: Map<number, number | null>) {
    const { state, view } = editor
    const node = state.doc.nodeAt(table.pos)
    if (!node || node.type.name !== 'table') return
    const tr = state.tr
    if (width !== undefined && width !== (typeof node.attrs.width === 'number' ? node.attrs.width : null)) {
      const full = width === null || width >= TABLE_SIZE.width.max
      tr.setNodeMarkup(table.pos, undefined, { ...node.attrs, width: full ? null : width, align: full ? null : node.attrs.align })
    }
    for (const [pos, height] of heights) {
      const row = tr.doc.nodeAt(pos)
      if (row && row.type.name === 'tableRow' && row.attrs.height !== height) tr.setNodeMarkup(pos, undefined, { ...row.attrs, height })
    }
    if (tr.docChanged) view.dispatch(tr)
  }

  function currentWidth(table: TableBox) {
    const node = editor.state.doc.nodeAt(table.pos)
    return typeof node?.attrs.width === 'number' ? (node.attrs.width as number) : null
  }

  function start(event: React.PointerEvent, index: number, kind: DragKind) {
    if (disabled || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const table = tables[index]
    if (!table) return
    const startX = event.clientX
    const startY = event.clientY
    // A centred table grows on both sides; a table on the right is sized from its left edge
    const factor = table.align === 'center' ? 2 : 1
    const side = table.align === 'right' ? -1 : 1
    let result: { width: number | null; heights: Map<number, number | null> } = { width: currentWidth(table), heights: new Map() }

    const move = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) / scale
      const dy = (moveEvent.clientY - startY) / scale
      if (kind.type === 'row') {
        const row = table.rows[kind.index]
        const height = Math.max(TABLE_SIZE.rowHeight.min * PX_PER_PT, row.bottom - row.top + dy)
        result = { width: result.width, heights: new Map([[row.pos, rowPt(height)]]) }
        setDrag({ table: index, preview: { left: table.left, top: table.top, width: table.width, height: table.height + (height - (row.bottom - row.top)), line: row.top + height, label: `${rowPt(height)} pt` } })
        return
      }
      const width = Math.min(table.line, Math.max(table.line * (TABLE_SIZE.width.min / 100), table.width + side * factor * dx))
      const percent = widthPercent(width, table.line)
      const left = table.align === 'center' ? table.lineLeft + (table.line - width) / 2 : table.align === 'right' ? table.lineLeft + table.line - width : table.left
      let height = table.height
      const heights = new Map<number, number | null>()
      if (kind.type === 'corner') {
        const ratio = Math.max(0.2, (table.height + dy) / Math.max(1, table.height))
        height = table.height * ratio
        // Every row by the same factor (a row's text still decides when it needs more)
        if (Math.abs(dy) >= 2) for (const row of table.rows) heights.set(row.pos, rowPt((row.bottom - row.top) * ratio))
      }
      result = { width: percent, heights }
      setDrag({ table: index, preview: { left, top: table.top, width, height, label: kind.type === 'corner' && heights.size ? `${percent}% · ${Math.round(height / PX_PER_PT)} pt high` : `${percent}%` } })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      setDrag(null)
      commit(table, result.width, result.heights)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  const index = drag?.table ?? hover
  const table = index !== null ? tables[index] : undefined
  if (!table || disabled) return null
  const edgeLeft = table.align === 'right' ? table.left - EDGE / 2 : table.left + table.width - EDGE / 2

  return (
    <div className="pointer-events-none absolute inset-0 z-[9]" aria-hidden="true">
      {/* Each row's line: that row's height */}
      {table.rows.map((row, rowIndex) => (
        <div
          key={row.pos}
          className="group pointer-events-auto absolute cursor-row-resize"
          style={{ left: table.left + EDGE, top: row.bottom - EDGE / 2, width: Math.max(0, table.width - EDGE * 2), height: EDGE }}
          title="Drag to change the row's height · double-click for the height its text needs"
          onPointerDown={(event) => start(event, index as number, { type: 'row', index: rowIndex })}
          onDoubleClick={() => commit(table, currentWidth(table), new Map([[row.pos, null]]))}
        >
          <div className="mt-[2px] h-[2px] w-full bg-green-500 opacity-0 group-hover:opacity-60" />
        </div>
      ))}

      {/* The side edge: the table's width */}
      <div
        className="group pointer-events-auto absolute cursor-col-resize"
        style={{ left: edgeLeft, top: table.top, width: EDGE, height: table.height }}
        title="Drag to change the table's width · double-click for full width"
        onPointerDown={(event) => start(event, index as number, { type: 'width' })}
        onDoubleClick={() => commit(table, null, new Map())}
      >
        <div className="mx-auto h-full w-[2px] bg-green-500 opacity-0 group-hover:opacity-60" />
      </div>

      {/* The corner: width and height */}
      <div
        className="pointer-events-auto absolute h-2.5 w-2.5 cursor-nwse-resize rounded-sm border border-white bg-green-600 shadow"
        style={{ left: (table.align === 'right' ? table.left : table.left + table.width) - 5, top: table.top + table.height - 5 }}
        title="Drag to resize the table"
        onPointerDown={(event) => start(event, index as number, { type: 'corner' })}
      />

      {drag && (
        <>
          <div className="absolute rounded-sm border-2 border-dashed border-green-600/80" style={{ left: drag.preview.left, top: drag.preview.top, width: drag.preview.width, height: drag.preview.height }} />
          {drag.preview.line !== undefined && <div className="absolute border-t-2 border-dashed border-green-600" style={{ left: drag.preview.left, top: drag.preview.line, width: drag.preview.width }} />}
          <span
            className={cn('absolute -translate-x-1/2 rounded bg-gray-900/85 px-1.5 py-0.5 text-[10px] font-medium text-white')}
            style={{ left: drag.preview.left + drag.preview.width / 2, top: Math.max(0, drag.preview.top - 20) }}
          >
            {drag.preview.label}
          </span>
        </>
      )}
    </div>
  )
}
