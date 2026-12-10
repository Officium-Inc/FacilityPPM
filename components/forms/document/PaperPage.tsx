'use client'

import { useEffect, useRef, useState } from 'react'
import type { BuilderPage } from '@/lib/forms/builder'
import { HEADER_STYLE, LETTERHEAD, PX_PER_PT, fillHeaderText, paperPt, pt, type HeaderFooter } from '@/lib/forms/document-style'
import { cn } from '@/lib/utils'

/**
 * The paper a document form is written on (D38): its size, the letterhead printed at the top, header/footer lines,
 * and a fit-to-width scaler. Shared by the editor and the on-screen form; no Tiptap here, so the form stays light.
 * Measurements are the PDF's (lib/forms/document-style.ts), in pt.
 */

export interface DocumentLetterhead {
  corporation: string
  addressLine: string | null
  contactLine: string | null
  /** The Report Settings logo, as a data URL. */
  logoUrl: string | null
}

export const PAPER_LABELS: Record<BuilderPage['size'], string> = { A4: 'A4', LEGAL: 'Legal (8.5 × 14 in)' }

/** The page in CSS pixels (96 per inch). */
export function paperSize(page: Pick<BuilderPage, 'size' | 'orientation'>) {
  const size = paperPt(page)
  return { width: size.width * PX_PER_PT, height: size.height * PX_PER_PT }
}

/** The letterhead and control number row as printed (from the property profile and Report Settings). */
export function PageLetterhead({ letterhead, serial, controlNo = '0000' }: { letterhead: DocumentLetterhead; serial: string; controlNo?: string }) {
  return (
    <div className="select-none" style={{ fontFamily: "'Arimo', Arial, Helvetica, sans-serif", color: '#111827' }} title="From the property profile and Report Settings; printed on every form">
      <div className="relative text-center" style={{ marginBottom: pt(LETTERHEAD.after) }}>
        {letterhead.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={letterhead.logoUrl} alt="" className="absolute left-0 top-0 object-contain" style={{ maxWidth: pt(LETTERHEAD.logo.width), maxHeight: pt(LETTERHEAD.logo.height) }} />
        )}
        <p className="font-bold uppercase" style={{ fontSize: pt(LETTERHEAD.corporationSize), lineHeight: 1.2, margin: 0 }}>
          {letterhead.corporation}
        </p>
        {letterhead.addressLine && (
          <p style={{ fontSize: pt(LETTERHEAD.lineSize), lineHeight: 1.2, margin: `${pt(LETTERHEAD.lineGap)} 0 0` }}>{letterhead.addressLine}</p>
        )}
        {letterhead.contactLine && (
          <p style={{ fontSize: pt(LETTERHEAD.lineSize), lineHeight: 1.2, margin: `${pt(LETTERHEAD.lineGap)} 0 0` }}>{letterhead.contactLine}</p>
        )}
      </div>
      {serial.trim() ? (
        <p className="flex items-end justify-end font-bold" style={{ margin: `${pt(LETTERHEAD.serial.marginTop)} 0 ${pt(LETTERHEAD.serial.marginBottom)}` }}>
          <span style={{ fontSize: pt(LETTERHEAD.serial.labelSize), marginRight: pt(4) }}>{serial.trim()}</span>
          <span style={{ fontSize: pt(LETTERHEAD.serial.valueSize), color: LETTERHEAD.serial.color, lineHeight: 1 }}>{controlNo}</span>
        </p>
      ) : (
        <div style={{ height: pt(LETTERHEAD.noSerialGap) }} />
      )}
    </div>
  )
}

/** A header or footer line (left, centre, right), tokens filled in. */
export function HeaderFooterLine({
  line,
  values,
  className,
  style,
}: {
  line: HeaderFooter
  values: { page: number | string; pages: number | string; form: string; controlNo: string }
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <div className={cn('pointer-events-none flex select-none gap-2', className)} style={{ fontFamily: 'var(--doc-font)', fontSize: pt(HEADER_STYLE.fontSize), color: HEADER_STYLE.color, lineHeight: 1.2, ...style }}>
      {(['left', 'center', 'right'] as const).map((side) => (
        <span key={side} className={cn('min-w-0 flex-1 truncate', side === 'center' && 'text-center', side === 'right' && 'text-right')}>
          {line[side] ? fillHeaderText(line[side] as string, values) : ''}
        </span>
      ))}
    </div>
  )
}

/**
 * A page drawn at its printed size and scaled down to fit its container (never up). Inputs inside keep working; the
 * frame takes the scaled height.
 */
export function ScaledPaper({ width, children, className }: { width: number; children: React.ReactNode; className?: string }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [height, setHeight] = useState<number | null>(null)

  useEffect(() => {
    const frame = outer.current
    const page = inner.current
    if (!frame || !page) return
    const observer = new ResizeObserver(() => {
      const next = Math.min(1, frame.clientWidth / width)
      setScale(next > 0 ? next : 1)
      setHeight(page.offsetHeight)
    })
    observer.observe(frame)
    observer.observe(page)
    return () => observer.disconnect()
  }, [width])

  return (
    <div ref={outer} className={cn('w-full overflow-hidden', className)} style={height !== null ? { height: height * scale } : undefined}>
      <div ref={inner} className="origin-top-left" style={{ width, transform: scale < 1 ? `scale(${scale})` : undefined }}>
        {children}
      </div>
    </div>
  )
}
