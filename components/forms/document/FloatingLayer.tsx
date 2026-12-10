'use client'

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { NodeSelection } from '@tiptap/pm/state'
import { AlertTriangle, ArrowDown, ArrowUp, CheckSquare, Copy, GripVertical, PenLine, Plus, TextCursorInput, Trash2 } from 'lucide-react'
import { FLOATING_LABELS, documentKeys, nextDocumentKey, type FloatingKind } from '@/lib/forms/document'
import { FLOATING_MIN, FLOATING_SIZES, PX_PER_PT, type DocumentLayout } from '@/lib/forms/document-style'
import { cn } from '@/lib/utils'
import { KIND_ICONS } from './nodes'

/**
 * The layer over the page of the document form editor (D38): free-placed fields (drag to move, corner to resize,
 * arrows to nudge), the handle beside each block (drag to move it, click for a menu) and the lines where printed
 * pages end. Free fields are stored on the document (`floating`, pinned to a block id); every change is one
 * transaction, so undo works. Positions are measured from the page's content box, before zoom.
 */

export interface FloatingItem {
  anchor: string
  x: number
  y: number
  w: number
  h: number
  kind: FloatingKind
  attrs: Record<string, unknown>
}

export interface FloatingApi {
  /** Places a new free field at a point of the screen (a drop); returns its key, or null when there is no block. */
  place: (kind: FloatingKind, clientX: number, clientY: number, attrs?: Record<string, unknown>) => string | null
  /** Scrolls a free field into view. */
  reveal: (key: string) => void
  /** A point of the screen in pt from the page's content box (before zoom). */
  point: (clientX: number, clientY: number) => { x: number; y: number } | null
  /** The block a point of the screen falls in, and the point relative to that block's top-left (pt). */
  locate: (clientX: number, clientY: number) => { anchor: string; x: number; y: number } | null
}

interface BlockBox {
  id: string | null
  type: string
  pos: number
  index: number
  top: number
  bottom: number
  element: HTMLElement
}

interface Props {
  editor: Editor
  /** The page's content box (inside the margins), which this layer covers. */
  box: HTMLDivElement | null
  scale: number
  layout: DocumentLayout
  /** Page height in pt (for the page-end lines). */
  pageHeight: number
  items: FloatingItem[]
  selected: string | null
  onSelect: (key: string | null) => void
  disabled?: boolean
}

/** Blocks the PDF splits across pages (others move whole to the next page). */
const SPLITTABLE = new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'table', 'columns'])

const round = (value: number) => Math.round(value * 2) / 2
const keyOf = (item: FloatingItem) => String(item.attrs.key)

function FieldFace({ item }: { item: FloatingItem }) {
  const label = String(item.attrs.label || FLOATING_LABELS[item.kind])
  if (item.kind === 'checkbox') return null
  if (item.kind === 'signature') {
    // Like PandaDoc's signature field: a box with a pen and the label in the middle
    return (
      <span className="flex h-full min-w-0 items-center justify-center gap-1.5 px-1.5 text-[12px] font-semibold">
        <PenLine className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
        {item.attrs.required === true && <span className="text-red-600">*</span>}
      </span>
    )
  }
  const Icon = item.kind === 'longText' ? TextCursorInput : KIND_ICONS[item.kind as keyof typeof KIND_ICONS] ?? TextCursorInput
  return (
    <span className={cn('flex h-full min-w-0 items-center gap-1 px-1', item.kind === 'longText' ? 'items-start pt-0.5' : '')}>
      <Icon className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
      <span className="truncate">{label}</span>
      {item.attrs.required === true && <span className="text-red-600">*</span>}
    </span>
  )
}

const FloatingLayer = forwardRef<FloatingApi, Props>(function FloatingLayer({ editor, box, scale, layout, pageHeight, items, selected, onSelect, disabled }, ref) {
  const [blocks, setBlocks] = useState<BlockBox[]>([])
  const [width, setWidth] = useState(0)
  const [drag, setDrag] = useState<{ key: string; left: number; top: number; w: number; h: number } | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [menu, setMenu] = useState<number | null>(null)
  const lastTop = useRef(new Map<string, number>())
  const itemsRef = useRef(items)
  itemsRef.current = items
  // The document the blocks were measured for (a change can name a block that isn't measured yet)
  const measuredDoc = useRef<unknown>(null)

  // ── Measuring ───────────────────────────────────────────────────────────
  const measure = useCallback(() => {
    if (!box || editor.isDestroyed) return
    measuredDoc.current = editor.state.doc
    const boxRect = box.getBoundingClientRect()
    const next: BlockBox[] = []
    let index = 0
    editor.state.doc.forEach((node, offset) => {
      const dom = editor.view.nodeDOM(offset)
      if (dom instanceof HTMLElement) {
        const rect = dom.getBoundingClientRect()
        next.push({ id: typeof node.attrs.id === 'string' ? node.attrs.id : null, type: node.type.name, pos: offset, index, top: (rect.top - boxRect.top) / scale, bottom: (rect.bottom - boxRect.top) / scale, element: dom })
      }
      index += 1
    })
    setBlocks(next)
    setWidth(box.clientWidth)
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

  const blockById = useMemo(() => new Map(blocks.filter((block) => block.id).map((block) => [block.id as string, block])), [blocks])

  /** The block a point belongs to: the last one whose top is at or above it (else the first). */
  const anchorAt = useCallback(
    (top: number) => {
      const withIds = blocks.filter((block) => block.id)
      let found = withIds[0]
      for (const block of withIds) if (block.top <= top + 0.5) found = block
      return found ?? null
    },
    [blocks]
  )

  const commit = useCallback(
    (next: FloatingItem[], history = true) => {
      const tr = editor.state.tr.setDocAttribute('floating', next)
      if (!history) tr.setMeta('addToHistory', false)
      editor.view.dispatch(tr)
    },
    [editor]
  )

  const update = useCallback(
    (key: string, patch: Partial<FloatingItem>) => commit(itemsRef.current.map((item) => (keyOf(item) === key ? { ...item, ...patch } : item))),
    [commit]
  )

  // Fields whose block was deleted are pinned again where they were last seen (not an undo step)
  useEffect(() => {
    if (!blocks.length || !blockById.size || measuredDoc.current !== editor.state.doc) return
    const lost = items.filter((item) => !blockById.has(item.anchor))
    if (!lost.length) return
    let changed = false
    const next = items.map((item) => {
      if (blockById.has(item.anchor)) return item
      const top = lastTop.current.get(keyOf(item)) ?? item.y * PX_PER_PT
      const anchor = anchorAt(top)
      if (!anchor?.id) return item
      changed = true
      return { ...item, anchor: anchor.id, y: round((top - anchor.top) / PX_PER_PT) }
    })
    if (changed) commit(next, false)
  }, [anchorAt, blockById, blocks.length, commit, editor, items])

  // ── Page-end lines ──────────────────────────────────────────────────────
  const guides = useMemo(() => {
    const pageContent = (pageHeight - layout.margins.top - layout.margins.bottom) * PX_PER_PT
    if (pageContent <= 0 || !blocks.length) return []
    const anchored = new Set(items.map((item) => item.anchor))
    const result: Array<{ y: number; page: number }> = []
    let pageTop = 0
    let pageEnd = pageContent
    for (const block of blocks) {
      if (block.type === 'pageBreak') {
        result.push({ y: block.bottom, page: result.length + 2 })
        pageTop = block.bottom
        pageEnd = pageTop + pageContent
        continue
      }
      // A block holding free fields prints whole on one page (unless it is a table)
      const whole = !SPLITTABLE.has(block.type) || (block.id && anchored.has(block.id) && block.type !== 'table')
      let guard = 0
      while (block.bottom > pageEnd + 0.5 && guard++ < 50) {
        const breakAt = whole && block.top > pageTop + 0.5 ? block.top : pageEnd
        result.push({ y: breakAt, page: result.length + 2 })
        pageTop = breakAt
        pageEnd = pageTop + pageContent
      }
    }
    return result
  }, [blocks, items, layout.margins.bottom, layout.margins.top, pageHeight])

  // ── New free fields ─────────────────────────────────────────────────────
  useImperativeHandle(
    ref,
    () => ({
      place(kind, clientX, clientY, attrs = {}) {
        if (!box) return null
        const boxRect = box.getBoundingClientRect()
        const size = FLOATING_SIZES[kind]
        const left = Math.min(Math.max(0, (clientX - boxRect.left) / scale), Math.max(0, box.clientWidth - size.w * PX_PER_PT))
        const top = (clientY - boxRect.top) / scale
        const anchor = anchorAt(top)
        if (!anchor?.id) return null
        const key = typeof attrs.key === 'string' && attrs.key ? attrs.key : nextDocumentKey(documentKeys(editor.getJSON()))
        const item: FloatingItem = {
          anchor: anchor.id,
          x: round(left / PX_PER_PT),
          y: round((top - anchor.top) / PX_PER_PT),
          w: size.w,
          h: size.h,
          kind,
          attrs: { label: FLOATING_LABELS[kind], ...(kind === 'select' ? { options: ['Option 1', 'Option 2'] } : {}), ...attrs, key },
        }
        commit([...itemsRef.current, item])
        onSelect(key)
        return key
      },
      reveal(key) {
        const element = box?.querySelector<HTMLElement>(`[data-floating-key="${CSS.escape(key)}"]`)
        element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        element?.focus({ preventScroll: true })
      },
      point(clientX, clientY) {
        if (!box) return null
        const boxRect = box.getBoundingClientRect()
        return { x: round((clientX - boxRect.left) / scale / PX_PER_PT), y: round((clientY - boxRect.top) / scale / PX_PER_PT) }
      },
      locate(clientX, clientY) {
        if (!box) return null
        const boxRect = box.getBoundingClientRect()
        const top = (clientY - boxRect.top) / scale
        const anchor = anchorAt(top)
        if (!anchor?.id) return null
        return { anchor: anchor.id, x: round(Math.max(0, (clientX - boxRect.left) / scale) / PX_PER_PT), y: round((top - anchor.top) / PX_PER_PT) }
      },
    }),
    [anchorAt, box, commit, editor, onSelect, scale]
  )

  // ── Moving, resizing, keys ──────────────────────────────────────────────
  function startMove(event: React.PointerEvent<HTMLDivElement>, item: FloatingItem, left: number, top: number) {
    if (disabled || event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const key = keyOf(item)
    onSelect(key)
    event.currentTarget.focus({ preventScroll: true })
    const startX = event.clientX
    const startY = event.clientY
    const w = item.w * PX_PER_PT
    const h = item.h * PX_PER_PT
    let moved = false
    let latest = { left, top }
    const move = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) / scale
      const dy = (moveEvent.clientY - startY) / scale
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      latest = { left: Math.min(Math.max(0, left + dx), Math.max(0, width - w)), top: top + dy }
      setDrag({ key, ...latest, w, h })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      setDrag(null)
      if (!moved) return
      const anchor = anchorAt(latest.top)
      if (anchor?.id) update(key, { anchor: anchor.id, x: round(latest.left / PX_PER_PT), y: round((latest.top - anchor.top) / PX_PER_PT) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  function startResize(event: React.PointerEvent, item: FloatingItem, left: number, top: number) {
    if (disabled) return
    event.preventDefault()
    event.stopPropagation()
    const key = keyOf(item)
    const startX = event.clientX
    const startY = event.clientY
    const startW = item.w * PX_PER_PT
    const startH = item.h * PX_PER_PT
    let latest = { w: startW, h: startH }
    const move = (moveEvent: PointerEvent) => {
      latest = {
        w: Math.min(Math.max(FLOATING_MIN.w * PX_PER_PT, startW + (moveEvent.clientX - startX) / scale), Math.max(FLOATING_MIN.w * PX_PER_PT, width - left)),
        h: Math.max(FLOATING_MIN.h * PX_PER_PT, startH + (moveEvent.clientY - startY) / scale),
      }
      setDrag({ key, left, top, ...latest })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      setDrag(null)
      update(key, { w: round(latest.w / PX_PER_PT), h: round(latest.h / PX_PER_PT) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  function onItemKey(event: React.KeyboardEvent, item: FloatingItem) {
    if (disabled) return
    const key = keyOf(item)
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      commit(itemsRef.current.filter((other) => keyOf(other) !== key))
      onSelect(null)
      editor.commands.focus()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      onSelect(null)
      editor.commands.focus()
      return
    }
    const step = event.shiftKey ? 10 : 1
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const delta = moves[event.key]
    if (!delta) return
    event.preventDefault()
    const maxX = Math.max(0, width / PX_PER_PT - item.w)
    update(key, { x: Math.min(maxX, Math.max(0, round(item.x + delta[0]))), y: round(item.y + delta[1]) })
  }

  // ── Block handle ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!box) return
    const onMove = (event: MouseEvent) => {
      if (menu !== null) return
      const rect = box.getBoundingClientRect()
      const y = (event.clientY - rect.top) / scale
      const found = blocks.find((block) => y >= block.top - 4 && y <= block.bottom + 4)
      setHover(found ? found.index : null)
    }
    const onLeave = () => {
      if (menu === null) setHover(null)
    }
    box.addEventListener('mousemove', onMove)
    box.addEventListener('mouseleave', onLeave)
    return () => {
      box.removeEventListener('mousemove', onMove)
      box.removeEventListener('mouseleave', onLeave)
    }
  }, [blocks, box, menu, scale])

  function startBlockDrag(event: React.DragEvent, block: BlockBox) {
    const { view } = editor
    const selection = NodeSelection.create(view.state.doc, block.pos)
    view.dispatch(view.state.tr.setSelection(selection))
    event.dataTransfer.clearData()
    event.dataTransfer.setData('text/plain', block.element.textContent ?? '')
    event.dataTransfer.effectAllowed = 'copyMove'
    event.dataTransfer.setDragImage(block.element, 0, 0)
    // ProseMirror moves the dragged slice when it is dropped in the editor
    view.dragging = { slice: selection.content(), move: true }
    setMenu(null)
  }

  function blockAction(action: 'up' | 'down' | 'duplicate' | 'delete' | 'above' | 'below', block: BlockBox) {
    const { state, view } = editor
    const node = state.doc.nodeAt(block.pos)
    if (!node) return
    const end = block.pos + node.nodeSize
    const tr = state.tr
    const paragraph = state.schema.nodes.paragraph
    switch (action) {
      case 'up': {
        if (block.index === 0) return
        const previous = state.doc.child(block.index - 1)
        tr.delete(block.pos, end).insert(block.pos - previous.nodeSize, node)
        break
      }
      case 'down': {
        if (block.index >= state.doc.childCount - 1) return
        const next = state.doc.child(block.index + 1)
        tr.insert(end + next.nodeSize, node).delete(block.pos, end)
        break
      }
      case 'duplicate':
        // The copy gets its own block id and field keys (BlockIds, UniqueFieldKeys)
        tr.insert(end, node.type.create({ ...node.attrs, id: null }, node.content, node.marks))
        break
      case 'delete':
        if (state.doc.childCount === 1) tr.replaceWith(block.pos, end, paragraph.create())
        else tr.delete(block.pos, end)
        break
      case 'above':
        tr.insert(block.pos, paragraph.create())
        break
      case 'below':
        tr.insert(end, paragraph.create())
        break
    }
    view.dispatch(tr.scrollIntoView())
    setMenu(null)
    editor.commands.focus()
  }

  const marginLeft = layout.margins.left * PX_PER_PT
  const marginRight = layout.margins.right * PX_PER_PT
  const handleBlock = (menu ?? hover) !== null ? blocks.find((block) => block.index === (menu ?? hover)) : undefined

  return (
    <div className="pointer-events-none absolute inset-0 z-10" aria-hidden={false}>
      {/* Where printed pages end */}
      {guides.map((guide) => (
        <div key={`${guide.page}-${guide.y}`} className="absolute" style={{ top: guide.y, left: -marginLeft, right: -marginRight }}>
          <div className="border-t border-dashed border-sky-400/70" />
          <span className="absolute -top-2.5 right-1 select-none rounded bg-sky-50 px-1 text-[10px] font-medium leading-4 text-sky-700 ring-1 ring-sky-200">Page {guide.page}</span>
        </div>
      ))}

      {/* Free fields */}
      {items.map((item) => {
        const key = keyOf(item)
        const block = blockById.get(item.anchor)
        if (!block) return null
        const baseLeft = item.x * PX_PER_PT
        const baseTop = block.top + item.y * PX_PER_PT
        lastTop.current.set(key, baseTop)
        const live = drag?.key === key ? drag : null
        const left = live?.left ?? baseLeft
        const top = live?.top ?? baseTop
        const w = live?.w ?? item.w * PX_PER_PT
        const h = live?.h ?? item.h * PX_PER_PT
        const isSelected = selected === key
        const staff = item.attrs.filledBy === 'staff'
        const split = guides.some((guide) => guide.y > top + 1 && guide.y < top + h - 1)
        return (
          <div
            key={key}
            data-floating-key={key}
            role="button"
            tabIndex={0}
            aria-label={`${String(item.attrs.label || FLOATING_LABELS[item.kind])}, free ${FLOATING_LABELS[item.kind].toLowerCase()} field`}
            title={split ? 'This field crosses the end of a page: it will print split. Move it up or down.' : `${FLOATING_LABELS[item.kind]} · drag to move, arrows to nudge, Delete to remove`}
            className={cn(
              'pointer-events-auto absolute cursor-move select-none overflow-hidden rounded-[3px] border text-[10px] font-medium leading-tight outline-none',
              staff ? 'border-sky-400 bg-sky-50/80 text-sky-800' : 'border-green-500 bg-green-50/80 text-green-800',
              isSelected && 'ring-2 ring-green-600 ring-offset-1',
              split && 'border-amber-500 bg-amber-50/80 text-amber-800',
              live && 'opacity-80 shadow-lg'
            )}
            style={{ left, top, width: w, height: h, fontFamily: "'Arimo', Arial, sans-serif" }}
            onPointerDown={(event) => startMove(event, item, baseLeft, baseTop)}
            onKeyDown={(event) => onItemKey(event, item)}
            onFocus={() => onSelect(key)}
          >
            {item.kind === 'checkbox' ? <CheckSquare className="m-auto h-full max-h-3 w-full max-w-3 opacity-70" aria-hidden="true" /> : <FieldFace item={item} />}
            {split && <AlertTriangle className="absolute right-0.5 top-0.5 h-3 w-3 text-amber-600" aria-hidden="true" />}
            {isSelected && !disabled && (
              <span
                role="presentation"
                className="absolute bottom-0 right-0 h-2.5 w-2.5 cursor-nwse-resize rounded-tl-sm bg-green-600"
                onPointerDown={(event) => startResize(event, item, baseLeft, baseTop)}
              />
            )}
          </div>
        )
      })}

      {/* Block handle and its menu */}
      {handleBlock && !disabled && (
        <div className="pointer-events-auto absolute" style={{ left: -26, top: handleBlock.top }}>
          <button
            type="button"
            draggable
            title="Drag to move · click for more"
            aria-label="Block options"
            aria-expanded={menu === handleBlock.index}
            className="flex h-6 w-5 cursor-grab items-center justify-center rounded text-gray-400 hover:bg-gray-200 hover:text-gray-700 active:cursor-grabbing"
            onMouseDown={(event) => event.stopPropagation()}
            onDragStart={(event) => startBlockDrag(event, handleBlock)}
            onClick={() => setMenu((current) => (current === handleBlock.index ? null : handleBlock.index))}
          >
            <GripVertical className="h-4 w-4" />
          </button>
          {menu === handleBlock.index && (
            <>
              <button type="button" className="fixed inset-0 z-20 cursor-default" aria-label="Close" onClick={() => setMenu(null)} />
              <div className="absolute left-0 top-7 z-30 w-48 overflow-hidden rounded-lg border border-gray-200 bg-white py-1 text-sm shadow-lg" role="menu">
                {(
                  [
                    ['up', 'Move up', ArrowUp],
                    ['down', 'Move down', ArrowDown],
                    ['duplicate', 'Duplicate', Copy],
                    ['above', 'Add a paragraph above', Plus],
                    ['below', 'Add a paragraph below', Plus],
                    ['delete', 'Delete', Trash2],
                  ] as const
                ).map(([action, label, Icon]) => (
                  <button
                    key={action}
                    type="button"
                    role="menuitem"
                    className={cn('flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-gray-50 disabled:opacity-40', action === 'delete' ? 'text-red-600' : 'text-gray-700')}
                    disabled={(action === 'up' && handleBlock.index === 0) || (action === 'down' && handleBlock.index >= blocks.length - 1)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => blockAction(action, handleBlock)}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
})

export default FloatingLayer
