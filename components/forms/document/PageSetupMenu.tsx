'use client'

import { useRef } from 'react'
import { Settings2 } from 'lucide-react'
import type { BuilderPage } from '@/lib/forms/builder'
import {
  FONTS,
  FONT_SIZES,
  HEADER_TEXT_MAX,
  HEADER_TOKENS,
  LINE_HEIGHTS,
  MARGIN_LIMITS,
  MARGIN_PRESETS,
  SPACING_STEPS,
  type DocumentLayout,
  type HeaderFooter,
  type Margins,
} from '@/lib/forms/document-style'
import { cn } from '@/lib/utils'
import { PAPER_LABELS } from './PaperPage'
import { ToolbarMenu } from './DocumentToolbar'

/**
 * Page setup of a document form (D38): paper, orientation and control number label (the template's page), and the
 * document's own layout — margins, default font, size and spacing, header and footer with page numbers. Layout
 * changes are edits of the document (undo works).
 */

const INPUT = 'h-8 w-full rounded-md border border-gray-300 px-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'
const LABEL = 'mb-1 block text-xs font-medium text-gray-600'

const inches = (points: number) => Math.round((points / 72) * 100) / 100

export function PageSetupMenu({
  page,
  onPageChange,
  layout,
  legacy,
  onLayoutChange,
  disabled,
}: {
  page: BuilderPage
  onPageChange?: (patch: Partial<BuilderPage>) => void
  layout: DocumentLayout
  /** The document has no layout of its own yet (it keeps the older print sizes). */
  legacy: boolean
  onLayoutChange: (patch: Partial<DocumentLayout>) => void
  disabled?: boolean
}) {
  const lastInput = useRef<{ line: 'header' | 'footer'; side: keyof HeaderFooter } | null>(null)
  const preset = MARGIN_PRESETS.find((item) => Object.values(layout.margins).every((value) => value === item.value))?.id ?? 'custom'

  function setMargin(side: keyof Margins, valueInches: string) {
    const value = Number(valueInches)
    if (!Number.isFinite(value)) return
    const points = Math.min(MARGIN_LIMITS.max, Math.max(MARGIN_LIMITS.min, Math.round(value * 72 * 2) / 2))
    onLayoutChange({ margins: { ...layout.margins, [side]: points } })
  }

  function setLine(line: 'header' | 'footer', side: keyof HeaderFooter, value: string) {
    const current = layout[line] ?? {}
    const next = { ...current, [side]: value.slice(0, HEADER_TEXT_MAX) || undefined }
    const kept = Object.fromEntries(Object.entries(next).filter(([, part]) => part)) as HeaderFooter
    onLayoutChange({ [line]: Object.keys(kept).length ? kept : undefined })
  }

  function insertToken(token: string) {
    const target = lastInput.current ?? { line: 'footer' as const, side: 'right' as const }
    const current = layout[target.line]?.[target.side] ?? ''
    setLine(target.line, target.side, `${current}${current && !current.endsWith(' ') ? ' ' : ''}${token}`)
  }

  return (
    <ToolbarMenu
      label="Page setup"
      align="right"
      width={340}
      disabled={disabled}
      button={
        <span className="flex items-center gap-1 px-0.5 text-gray-700">
          <Settings2 className="h-4 w-4" aria-hidden="true" /> <span className="hidden text-sm lg:inline">Page</span>
        </span>
      }
    >
      {() => (
        <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          {legacy && (
            <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
              This form keeps the sizes it was made with. Changing anything here gives it its own page layout.
            </p>
          )}
          {onPageChange && (
            <section className="grid grid-cols-2 gap-2">
              <label>
                <span className={LABEL}>Paper</span>
                <select className={INPUT} value={page.size} onChange={(event) => onPageChange({ size: event.target.value as BuilderPage['size'] })}>
                  {(Object.keys(PAPER_LABELS) as Array<BuilderPage['size']>).map((size) => (
                    <option key={size} value={size}>
                      {PAPER_LABELS[size]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={LABEL}>Orientation</span>
                <select className={INPUT} value={page.orientation} onChange={(event) => onPageChange({ orientation: event.target.value as BuilderPage['orientation'] })}>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                </select>
              </label>
              <label className="col-span-2">
                <span className={LABEL}>Control number at the top right</span>
                <input className={INPUT} maxLength={20} placeholder="e.g. No. (empty: none)" value={page.serial} onChange={(event) => onPageChange({ serial: event.target.value })} />
              </label>
            </section>
          )}

          <section>
            <span className={LABEL}>Margins</span>
            <select
              className={INPUT}
              value={preset}
              onChange={(event) => {
                const chosen = MARGIN_PRESETS.find((item) => item.id === event.target.value)
                if (chosen) onLayoutChange({ margins: { top: chosen.value, right: chosen.value, bottom: chosen.value, left: chosen.value } })
              }}
            >
              {MARGIN_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              {preset === 'custom' && <option value="custom">Custom</option>}
            </select>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                <label key={side} className="text-[11px] text-gray-500">
                  {side[0].toUpperCase() + side.slice(1)} (in)
                  <input
                    type="number"
                    min={inches(MARGIN_LIMITS.min)}
                    max={inches(MARGIN_LIMITS.max)}
                    step={0.05}
                    className={cn(INPUT, 'mt-0.5 h-7 px-1.5 text-xs')}
                    value={inches(layout.margins[side])}
                    onChange={(event) => setMargin(side, event.target.value)}
                  />
                </label>
              ))}
            </div>
          </section>

          <section className="grid grid-cols-2 gap-2">
            <label className="col-span-2">
              <span className={LABEL}>Default font</span>
              <select className={INPUT} value={layout.font} style={{ fontFamily: `'${layout.font}'` }} onChange={(event) => onLayoutChange({ font: event.target.value as DocumentLayout['font'] })}>
                {FONTS.map((font) => (
                  <option key={font.family} value={font.family}>
                    {font.family} ({font.like})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Size (pt)</span>
              <select className={INPUT} value={layout.fontSize} onChange={(event) => onLayoutChange({ fontSize: Number(event.target.value) })}>
                {[...new Set([...FONT_SIZES.filter((size) => size <= 16), layout.fontSize])].sort((a, b) => a - b).map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>Line spacing</span>
              <select className={INPUT} value={layout.lineHeight} onChange={(event) => onLayoutChange({ lineHeight: Number(event.target.value) })}>
                {[...new Set([...LINE_HEIGHTS, layout.lineHeight])].sort((a, b) => a - b).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="col-span-2">
              <span className={LABEL}>Space after paragraphs (pt)</span>
              <select className={INPUT} value={layout.paragraphAfter} onChange={(event) => onLayoutChange({ paragraphAfter: Number(event.target.value) })}>
                {[...new Set([...SPACING_STEPS, layout.paragraphAfter])].sort((a, b) => a - b).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {(['header', 'footer'] as const).map((line) => (
            <section key={line}>
              <span className={LABEL}>{line === 'header' ? 'Header (top of every page)' : 'Footer (bottom of every page)'}</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['left', 'center', 'right'] as const).map((side) => (
                  <input
                    key={side}
                    className={cn(INPUT, 'h-7 px-1.5 text-xs', side === 'center' && 'text-center', side === 'right' && 'text-right')}
                    placeholder={side === 'left' ? 'Left' : side === 'center' ? 'Centre' : 'Right'}
                    maxLength={HEADER_TEXT_MAX}
                    value={layout[line]?.[side] ?? ''}
                    onFocus={() => {
                      lastInput.current = { line, side }
                    }}
                    onChange={(event) => setLine(line, side, event.target.value)}
                  />
                ))}
              </div>
            </section>
          ))}
          <div>
            <p className="mb-1 text-[11px] text-gray-500">Insert into the last box you clicked:</p>
            <div className="flex flex-wrap gap-1">
              {HEADER_TOKENS.map((item) => (
                <button
                  key={item.token}
                  type="button"
                  className="rounded border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[11px] text-violet-800 hover:bg-violet-100"
                  title={item.token}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertToken(item.token)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-gray-400">e.g. &quot;Page {'{page}'} of {'{pages}'}&quot;</p>
          </div>
        </div>
      )}
    </ToolbarMenu>
  )
}
