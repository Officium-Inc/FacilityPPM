/**
 * The shared styles of document forms (D38). The editor, the on-screen form and the PDF all lay out the page from
 * these numbers, in pt, with the same font files (public/fonts/forms), so text and free-placed fields land in the
 * same place on screen and on paper. Client-safe.
 */

// ── Fonts ───────────────────────────────────────────────────────────────────

/** Fonts the editor offers: free look-alikes of the Office fonts (same letter widths), shipped as static TTFs. */
export const FONTS = [
  { family: 'Arimo', like: 'Arial', fallback: 'Arial, Helvetica, sans-serif' },
  { family: 'Carlito', like: 'Calibri', fallback: 'Calibri, sans-serif' },
  { family: 'Tinos', like: 'Times New Roman', fallback: "'Times New Roman', Times, serif" },
  { family: 'Caladea', like: 'Cambria', fallback: 'Cambria, Georgia, serif' },
  { family: 'Cousine', like: 'Courier New', fallback: "'Courier New', monospace" },
] as const

export type FontFamily = (typeof FONTS)[number]['family']

/** File names of a family: `/fonts/forms/<Family>-<Style>.ttf`. */
export const FONT_STYLES = ['Regular', 'Bold', 'Italic', 'BoldItalic'] as const
export const FONT_URL_BASE = '/fonts/forms'

const FONT_BY_NAME = new Map<string, FontFamily>(
  FONTS.flatMap((font) => [
    [font.family.toLowerCase(), font.family],
    [font.like.toLowerCase(), font.family],
  ])
)
// Common names of the same designs (pasted from Word or the web)
for (const [name, family] of [
  ['helvetica', 'Arimo'],
  ['liberation sans', 'Arimo'],
  ['times', 'Tinos'],
  ['liberation serif', 'Tinos'],
  ['courier', 'Cousine'],
  ['liberation mono', 'Cousine'],
] as const) {
  FONT_BY_NAME.set(name, family)
}

/**
 * A catalog family for a CSS font-family value (`"Calibri", sans-serif` → Carlito), or null when none of its names is
 * one of ours.
 */
export function normalizeFontFamily(value: unknown): FontFamily | null {
  if (typeof value !== 'string') return null
  for (const part of value.split(',')) {
    const name = part.trim().replace(/^["']|["']$/g, '').toLowerCase()
    const family = FONT_BY_NAME.get(name)
    if (family) return family
  }
  return null
}

/** The CSS font-family list of a catalog family. */
export function fontCss(family: FontFamily) {
  const font = FONTS.find((item) => item.family === family) ?? FONTS[0]
  return `'${font.family}', ${font.fallback}`
}

export const FONT_SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36] as const
export const FONT_SIZE_LIMITS = { min: 6, max: 72 }

/** A font size in pt from a CSS value (`'14pt'`, `'18px'`, `14`), rounded to half points, or null. */
export function parseFontSize(value: unknown): number | null {
  let pt: number | null = null
  if (typeof value === 'number') pt = value
  else if (typeof value === 'string') {
    const match = /^\s*(\d+(?:\.\d+)?)\s*(pt|px)?\s*$/i.exec(value)
    if (match) pt = match[2]?.toLowerCase() === 'px' ? Number(match[1]) * 0.75 : Number(match[1])
  }
  if (pt === null || !Number.isFinite(pt)) return null
  return Math.min(FONT_SIZE_LIMITS.max, Math.max(FONT_SIZE_LIMITS.min, Math.round(pt * 2) / 2))
}

// ── Colours ─────────────────────────────────────────────────────────────────

/** `#rrggbb` (lower case) from `#rgb`, `#rrggbb` or `rgb(r, g, b)`, or null. */
export function normalizeColor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim().toLowerCase()
  let match = /^#([0-9a-f]{6})$/.exec(text)
  if (match) return `#${match[1]}`
  match = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text)
  if (match) return `#${match[1]}${match[1]}${match[2]}${match[2]}${match[3]}${match[3]}`
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(?:1|1\.0+|0?\.\d+|0)\s*)?\)$/.exec(text)
  if (rgb) {
    const parts = rgb.slice(1, 4).map((part) => Math.min(255, Number(part)))
    return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`
  }
  return null
}

/** Text colours offered by the editor (any `#rrggbb` is accepted). */
export const TEXT_COLORS = [
  '#000000', '#374151', '#6b7280', '#9ca3af',
  '#b91c1c', '#dc2626', '#ea580c', '#ca8a04',
  '#15803d', '#16a34a', '#0f766e', '#0369a1',
  '#1d4ed8', '#4338ca', '#7e22ce', '#be185d',
]

/** Highlight colours offered by the editor. The default highlight is the first. */
export const HIGHLIGHT_COLORS = ['#fef08a', '#bbf7d0', '#bae6fd', '#fbcfe8', '#fed7aa', '#e5e7eb']
export const DEFAULT_HIGHLIGHT = HIGHLIGHT_COLORS[0]

/** Cell background colours offered by the table toolbar. */
export const CELL_COLORS = ['#f3f4f6', '#e5e7eb', '#fef9c3', '#dcfce7', '#e0f2fe', '#fce7f3', '#ffedd5', '#ede9fe']

// ── Page layout ─────────────────────────────────────────────────────────────

export interface Margins {
  top: number
  right: number
  bottom: number
  left: number
}

/** A header or footer line: text on the left, centre and right, with {page} {pages} {form} {controlNo}. */
export interface HeaderFooter {
  left?: string
  center?: string
  right?: string
}

export interface DocumentLayout {
  margins: Margins
  /** Default font of the text. */
  font: FontFamily
  /** Default text size (pt). */
  fontSize: number
  /** Default line spacing (multiple of the font size). */
  lineHeight: number
  /** Space after a paragraph (pt). */
  paragraphAfter: number
  header?: HeaderFooter
  footer?: HeaderFooter
}

/** New documents. */
export const DEFAULT_LAYOUT: DocumentLayout = {
  margins: { top: 54, right: 54, bottom: 54, left: 54 },
  font: 'Arimo',
  fontSize: 11,
  lineHeight: 1.15,
  paragraphAfter: 6,
}

/**
 * Documents saved before page layouts existed (no `layout` attribute): the values their PDFs always used, so
 * published forms keep printing the same (Arimo has Helvetica's letter widths).
 */
export const LEGACY_LAYOUT: DocumentLayout = {
  margins: { top: 26, right: 34, bottom: 40, left: 34 },
  font: 'Arimo',
  fontSize: 9.5,
  lineHeight: 1.45,
  paragraphAfter: 6,
}

export const MARGIN_LIMITS = { min: 18, max: 144 }
export const MARGIN_PRESETS = [
  { id: 'normal', label: 'Normal (1 in)', value: 72 },
  { id: 'moderate', label: 'Moderate (0.75 in)', value: 54 },
  { id: 'narrow', label: 'Narrow (0.5 in)', value: 36 },
] as const

export const LINE_HEIGHTS = [1, 1.15, 1.5, 2] as const
export const LINE_HEIGHT_LIMITS = { min: 1, max: 3 }
export const SPACING_STEPS = [0, 6, 12, 18, 24] as const
export const SPACING_MAX = 48
/** One indent step (pt) and the deepest indent. */
export const INDENT_STEP = 36
export const INDENT_MAX = 8

/** Header/footer tokens. */
export const HEADER_TOKENS = [
  { token: '{page}', label: 'Page number' },
  { token: '{pages}', label: 'Number of pages' },
  { token: '{form}', label: 'Form name' },
  { token: '{controlNo}', label: 'Control number' },
] as const
export const HEADER_TEXT_MAX = 120

/** The layout of a document (its own, or the legacy one when it has none). */
export function layoutOf(document: { attrs?: { layout?: DocumentLayout | null } | null } | null | undefined): DocumentLayout {
  return document?.attrs?.layout ?? LEGACY_LAYOUT
}

/** A header/footer text with its tokens filled in. */
export function fillHeaderText(text: string, values: { page: number | string; pages: number | string; form: string; controlNo: string }) {
  return text
    .replace(/\{page\}/g, String(values.page))
    .replace(/\{pages\}/g, String(values.pages))
    .replace(/\{form\}/g, values.form)
    .replace(/\{controlNo\}/g, values.controlNo)
}

export function hasHeaderText(line: HeaderFooter | undefined): line is HeaderFooter {
  return Boolean(line && (line.left || line.center || line.right))
}

/** Header and footer text sit in the margins; their size and distance from the page edge. */
export const HEADER_STYLE = { fontSize: 8, color: '#6b7280' }
export function headerTop(margins: Margins) {
  return Math.max(10, Math.round(margins.top / 2 - 5))
}
export function footerBottom(margins: Margins) {
  return Math.max(18, Math.round(margins.bottom / 2 - 5))
}

// ── Paper ───────────────────────────────────────────────────────────────────

/** Page sizes in pt (react-pdf's sizes). */
export const PAPER_PT = {
  A4: { width: 595.28, height: 841.89 },
  LEGAL: { width: 612, height: 1008 },
} as const

export const PX_PER_PT = 4 / 3
export const pt = (value: number) => `${Math.round(value * 100) / 100}pt`

export function paperPt(page: { size: 'A4' | 'LEGAL'; orientation: 'portrait' | 'landscape' }) {
  const paper = PAPER_PT[page.size]
  return page.orientation === 'landscape' ? { width: paper.height, height: paper.width } : { width: paper.width, height: paper.height }
}

// ── Text blocks ─────────────────────────────────────────────────────────────

/** Heading sizes as a multiple of the text size (legacy 9.5pt → 15 / 12.5 / 10.5). */
const HEADING_SCALE = { 1: 1.58, 2: 1.32, 3: 1.1 } as const
export function headingSize(layout: DocumentLayout, level: 1 | 2 | 3) {
  return Math.round(layout.fontSize * HEADING_SCALE[level] * 2) / 2
}
export const HEADING_SPACE = { before: { 1: 2, 2: 6, 3: 6 }, after: 5 } as const

/** Lists: indent of the marker column, nested indent, marker width, gap between items, space after the list. */
export const LIST = { indent: 4, nested: 12, marker: 16, itemGap: 2, after: 6 }

/** Tables: cell padding, minimum row height, border, space after; cell text is half a point smaller. */
export const TABLE = { padding: 4, minHeight: 18, border: 0.75, after: 8, headerBackground: '#f3f4f6', borderColor: '#111827' }
/** A table's width (percent of the line) and a row's least height (pt), set by dragging its edges in the editor. */
export const TABLE_SIZE = { width: { min: 10, max: 100 }, rowHeight: { min: 8, max: 600 } } as const
export function cellFontSize(layout: DocumentLayout) {
  return Math.max(FONT_SIZE_LIMITS.min, layout.fontSize - 0.5)
}
/** Line spacing in table cells: the layout's (legacy documents keep their tighter 1.35). */
export function cellLineHeight(layout: DocumentLayout) {
  return layout === LEGACY_LAYOUT ? 1.35 : layout.lineHeight
}

export const NOTICE = { background: '#f3f4f6', border: 3, borderColor: '#9ca3af', paddingY: 6, paddingX: 8, after: 8 }

/**
 * Pricing tables as printed (pt): the label, the relative column widths, the box column for optional items, the
 * description under an item's name, and the totals block (its share of the line).
 */
export const PRICING = {
  labelSize: 8.5,
  columns: { item: 5, price: 2, qty: 1.2, discount: 1.2, amount: 2 },
  box: 16,
  descriptionColor: '#4b5563',
  totalsWidth: '45%',
}

/** The font amounts print in: the document's, except Caladea, which has no peso sign (Tinos, also a serif, does). */
export function moneyFont(font: FontFamily): FontFamily {
  return font === 'Caladea' ? 'Tinos' : font
}
export const BLOCK_AFTER = 8

/** Widths of in-line fields (pt). */
export const INLINE_WIDTHS = { short: 72, medium: 144, long: 216 } as const

/** Free (floating) fields: default box sizes per kind, and the smallest box. */
export const FLOATING_SIZES = {
  text: { w: 144, h: 18 },
  number: { w: 72, h: 18 },
  date: { w: 96, h: 18 },
  time: { w: 72, h: 18 },
  datetime: { w: 132, h: 18 },
  select: { w: 132, h: 18 },
  yes_no: { w: 96, h: 18 },
  checkbox: { w: 14, h: 14 },
  signature: { w: 180, h: 48 },
  longText: { w: 216, h: 54 },
} as const
export const FLOATING_MIN = { w: 10, h: 10 }
export const FLOATING_LIMITS = { x: 1200, yMin: -200, yMax: 4000, w: 1200, h: 1000 }

/** Space a top-level block keeps above itself (pt), for placing free fields from its top in the PDF. */
export function blockMarginTop(node: { type: string; attrs?: object | null }) {
  const attrs = (node.attrs ?? {}) as { spaceBefore?: unknown; level?: unknown }
  if (node.type === 'paragraph' || node.type === 'heading') {
    if (typeof attrs.spaceBefore === 'number') return attrs.spaceBefore
    return node.type === 'heading' ? HEADING_SPACE.before[(attrs.level as 1 | 2 | 3) ?? 2] ?? 6 : 0
  }
  if (node.type === 'signatureBlock') return 10
  if (node.type === 'horizontalRule') return 6
  return 0
}

// ── Letterhead (the PDF's, measured in pt; the editor shows the same) ───────

export const LETTERHEAD = {
  logo: { width: 90, height: 42 },
  corporationSize: 16,
  lineSize: 8.5,
  lineGap: 1.5,
  after: 6,
  serial: { marginTop: 8, marginBottom: 10, labelSize: 10, valueSize: 14, color: '#a61c1c' },
  /** Space under the letterhead when the form has no control number row. */
  noSerialGap: 8,
}

/** CSS variables of a page (the `.doc-paper` rules read them). */
export function paperVars(layout: DocumentLayout): Record<string, string> {
  return {
    '--doc-font': fontCss(layout.font),
    '--doc-size': pt(layout.fontSize),
    '--doc-line': String(layout.lineHeight),
    '--doc-after': pt(layout.paragraphAfter),
    '--doc-h1': pt(headingSize(layout, 1)),
    '--doc-h2': pt(headingSize(layout, 2)),
    '--doc-h3': pt(headingSize(layout, 3)),
    '--doc-cell-size': pt(cellFontSize(layout)),
    '--doc-cell-line': String(cellLineHeight(layout)),
  }
}
