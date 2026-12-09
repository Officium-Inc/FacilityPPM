import type { BuilderPage } from '@/lib/forms/builder'

/**
 * The paper a document form is written on (D38): its size on screen and the letterhead printed at the top of every
 * form. Shared by the editor and its preview; no Tiptap here, so the preview stays light.
 */

export interface DocumentLetterhead {
  corporation: string
  addressLine: string | null
  contactLine: string | null
  /** The Report Settings logo, as a data URL. */
  logoUrl: string | null
}

/** Page sizes in CSS pixels (96 per inch), as printed. */
const PAPER_PX: Record<BuilderPage['size'], { width: number; height: number }> = {
  A4: { width: 794, height: 1123 },
  LEGAL: { width: 816, height: 1344 },
}

export const PAPER_LABELS: Record<BuilderPage['size'], string> = { A4: 'A4', LEGAL: 'Legal (8.5 × 14 in)' }

export function paperSize(page: Pick<BuilderPage, 'size' | 'orientation'>) {
  const paper = PAPER_PX[page.size]
  return page.orientation === 'landscape' ? { width: paper.height, height: paper.width } : paper
}

/** The letterhead and control number as printed (from the property profile and Report Settings). */
export function PageLetterhead({ letterhead, serial, controlNo = '0000' }: { letterhead: DocumentLetterhead; serial: string; controlNo?: string }) {
  return (
    <div className="relative select-none px-14 pt-10 text-center" title="From the property profile and Report Settings; printed on every form">
      {letterhead.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={letterhead.logoUrl} alt="" className="absolute left-14 top-10 max-h-14 max-w-[7.5rem] object-contain" />
      )}
      <p className="text-xl font-bold uppercase tracking-wide text-gray-900">{letterhead.corporation}</p>
      {letterhead.addressLine && <p className="text-xs text-gray-600">{letterhead.addressLine}</p>}
      {letterhead.contactLine && <p className="text-xs text-gray-600">{letterhead.contactLine}</p>}
      {serial.trim() && (
        <p className="mt-3 text-right">
          <span className="text-sm font-bold text-gray-900">{serial.trim()}</span> <span className="text-lg font-bold text-red-700">{controlNo}</span>
        </p>
      )}
    </div>
  )
}
