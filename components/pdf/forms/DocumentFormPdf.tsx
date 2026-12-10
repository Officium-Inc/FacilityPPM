import React from 'react'
import { Image, Page, Line as SvgLine, Svg, Text, View } from '@react-pdf/renderer'
import {
  floatingByAnchor,
  signatureKeys,
  tableColumnWidths,
  tableSlots,
  tokenKey,
  type DocAlign,
  type DocBlock,
  type DocBlockFormat,
  type DocFlowBlock,
  type DocInline,
  type DocList,
  type DocMark,
  type DocParagraph,
  type DocPricingTable,
  type DocTable,
  type DocTextBlock,
  type FieldSize,
  type FloatingField,
} from '@/lib/forms/document'
import { formatCentavos, formatQty, pricingTotals, type PricingItem } from '@/lib/forms/pricing'
import {
  BLOCK_AFTER,
  DEFAULT_HIGHLIGHT,
  HEADER_STYLE,
  HEADING_SPACE,
  INDENT_STEP,
  LIST,
  NOTICE,
  PRICING,
  TABLE,
  blockMarginTop,
  cellFontSize,
  cellLineHeight,
  fillHeaderText,
  footerBottom,
  hasHeaderText,
  headerTop,
  headingSize,
  layoutOf,
  moneyFont,
  parseFontSize,
  type DocumentLayout,
  type FontFamily,
  type HeaderFooter,
} from '@/lib/forms/document-style'
import { formatFormDate, formatFormValue } from '@/lib/forms/format'
import { pdfFontFamily } from '@/lib/forms/pdf-fonts'
import type { FormData, FormField } from '@/lib/forms/schema'
import { CheckBox, Footer, LINE, Letterhead, Ruled, TitleRow, s, type FormPdfProps } from './primitives'

/**
 * Document forms as PDFs (D38): the form's document laid out as written — headings, formatted text with the answers
 * in place (underlined), tables with merged cells, images, notices, two columns, signature blocks, free-placed
 * fields — under the property letterhead, with the document's margins, fonts, header and footer. Every size comes
 * from lib/forms/document-style.ts, the numbers the editor and the on-screen form use, so the page matches.
 * Blank forms print lines to fill by hand. Pages break where the author put a break, and where a page is full.
 */

const BLANKS: Record<FieldSize, string> = { short: '_'.repeat(12), medium: '_'.repeat(22), long: '_'.repeat(38) }
const ALIGN: Record<DocAlign, 'left' | 'center' | 'right' | 'justify'> = { left: 'left', center: 'center', right: 'right', justify: 'justify' }

interface Context {
  values: FormData
  blank: boolean
  fields: Map<string, FormField>
  controlNo: string | null
  images: Record<string, string>
  layout: DocumentLayout
}

/** What a run of text inherits: the paragraph's font, size, and bold (headings, header cells). */
interface RunBase {
  family: FontFamily
  fontSize: number
  bold?: boolean
}

/** The answer of a field as text, or a blank line when it has none (or on a blank form). */
function answer(ctx: Context, key: string, size: FieldSize = 'medium') {
  const field = ctx.fields.get(key)
  const value = ctx.blank || !field ? '' : formatFormValue(field, ctx.values[key])
  return value || BLANKS[size]
}

/** The style of a run of text from its marks. */
function runStyle(marks: DocMark[] | undefined, base: RunBase) {
  const has = (type: string) => Boolean(marks?.some((mark) => mark.type === type))
  const textStyle = marks?.find((mark): mark is Extract<DocMark, { type: 'textStyle' }> => mark.type === 'textStyle')?.attrs
  const highlight = marks?.find((mark): mark is Extract<DocMark, { type: 'highlight' }> => mark.type === 'highlight')
  const raised = has('superscript') ? 'super' : has('subscript') ? 'sub' : null
  const size = (textStyle?.fontSize ? parseFontSize(textStyle.fontSize) : null) ?? base.fontSize
  const decoration = [has('underline') ? 'underline' : '', has('strike') ? 'line-through' : ''].filter(Boolean).join(' ')
  return {
    fontFamily: pdfFontFamily(textStyle?.fontFamily ?? base.family),
    fontWeight: (base.bold || has('bold') ? 'bold' : 'normal') as 'bold' | 'normal',
    fontStyle: (has('italic') ? 'italic' : 'normal') as 'italic' | 'normal',
    fontSize: raised ? size * 0.7 : size,
    ...(raised ? { verticalAlign: raised as 'super' | 'sub' } : {}),
    ...(decoration ? { textDecoration: decoration as 'underline' } : {}),
    ...(textStyle?.color ? { color: textStyle.color } : {}),
    ...(highlight ? { backgroundColor: highlight.attrs?.color ?? DEFAULT_HIGHLIGHT } : {}),
  }
}

function Inline({ nodes, ctx, base }: { nodes: DocInline[] | undefined; ctx: Context; base: RunBase }) {
  const plain = { fontFamily: pdfFontFamily(base.family), fontWeight: 'normal' as const, fontStyle: 'normal' as const }
  return (
    <>
      {(nodes ?? []).map((node, index) => {
        switch (node.type) {
          case 'text':
            return (
              <Text key={index} style={runStyle(node.marks, base)}>
                {node.text}
              </Text>
            )
          case 'hardBreak':
            return <Text key={index}>{'\n'}</Text>
          case 'field': {
            const field = ctx.fields.get(node.attrs.key)
            const filled = !ctx.blank && Boolean(field && formatFormValue(field, ctx.values[node.attrs.key]))
            return (
              <Text key={index} style={filled ? { ...plain, textDecoration: 'underline' } : plain}>
                {` ${answer(ctx, node.attrs.key, node.attrs.size)} `}
              </Text>
            )
          }
          case 'token':
            return (
              <Text key={index} style={runStyle(undefined, base)}>
                {answer(ctx, tokenKey(node.attrs.binding))}
              </Text>
            )
          case 'controlNo':
            return (
              <Text key={index} style={{ fontFamily: pdfFontFamily(base.family), fontWeight: 'bold', color: '#a61c1c' }}>
                {ctx.blank || !ctx.controlNo ? BLANKS.short : ctx.controlNo}
              </Text>
            )
        }
      })}
    </>
  )
}

/** Paragraph formatting (line spacing, space before/after, indent, alignment) over the layout's defaults. */
function formatStyle(format: DocBlockFormat | undefined, ctx: Context, defaults: { before: number; after: number; lineHeight?: number }) {
  return {
    lineHeight: format?.lineHeight ?? defaults.lineHeight ?? ctx.layout.lineHeight,
    marginTop: format?.spaceBefore ?? defaults.before,
    marginBottom: format?.spaceAfter ?? defaults.after,
    ...(format?.indent ? { marginLeft: format.indent * INDENT_STEP } : {}),
    textAlign: ALIGN[format?.textAlign ?? 'left'],
  }
}

function Paragraph({ node, ctx, compact = false, flush = false }: { node: DocParagraph; ctx: Context; compact?: boolean; flush?: boolean }) {
  const base: RunBase = { family: ctx.layout.font, fontSize: ctx.layout.fontSize }
  const style = formatStyle(node.attrs, ctx, { before: 0, after: flush ? 0 : compact ? LIST.itemGap : ctx.layout.paragraphAfter })
  return (
    <Text style={{ fontFamily: pdfFontFamily(base.family), fontSize: base.fontSize, ...style }}>
      {node.content?.length ? <Inline nodes={node.content} ctx={ctx} base={base} /> : ' '}
    </Text>
  )
}

function List({ node, ctx, depth = 0 }: { node: DocList; ctx: Context; depth?: number }) {
  const start = node.type === 'orderedList' ? node.attrs?.start ?? 1 : 1
  const size = ctx.layout.fontSize
  return (
    <View style={{ marginBottom: depth ? 0 : LIST.after, paddingLeft: depth ? LIST.nested : LIST.indent }}>
      {node.content.map((item, index) => (
        <View key={index} style={{ flexDirection: 'row', marginBottom: LIST.itemGap }} wrap={false}>
          <Text style={{ fontFamily: pdfFontFamily(ctx.layout.font), fontSize: size, lineHeight: ctx.layout.lineHeight, width: LIST.marker }}>
            {node.type === 'orderedList' ? `${start + index}.` : '•'}
          </Text>
          <View style={{ flex: 1 }}>
            {item.content.map((child, childIndex) =>
              child.type === 'paragraph' ? <Paragraph key={childIndex} node={child} ctx={ctx} compact /> : <List key={childIndex} node={child} ctx={ctx} depth={depth + 1} />
            )}
          </View>
        </View>
      ))}
    </View>
  )
}

function TextBlock({ node, ctx, flush = false }: { node: DocTextBlock; ctx: Context; flush?: boolean }) {
  if (node.type === 'paragraph') return <Paragraph node={node} ctx={ctx} flush={flush} />
  if (node.type === 'heading') {
    const base: RunBase = { family: ctx.layout.font, fontSize: headingSize(ctx.layout, node.attrs.level), bold: true }
    const style = formatStyle(node.attrs, ctx, { before: HEADING_SPACE.before[node.attrs.level], after: flush ? 0 : HEADING_SPACE.after })
    return (
      <Text style={{ fontFamily: pdfFontFamily(base.family), fontWeight: 'bold', fontSize: base.fontSize, ...style }} minPresenceAhead={30}>
        {node.content?.length ? <Inline nodes={node.content} ctx={ctx} base={base} /> : ' '}
      </Text>
    )
  }
  return <List node={node} ctx={ctx} />
}

/**
 * A table. Each cell draws its own top and left border, so a merged cell has no line through it: it prints its
 * content in its first row, and the rows below show the rest of it (no top border, same background).
 */
function Table({ node, ctx }: { node: DocTable; ctx: Context }) {
  const slots = tableSlots(node)
  const widths = tableColumnWidths(node)
  const borders = node.attrs?.borders !== 'none'
  const border = { width: TABLE.border, color: TABLE.borderColor }
  const size = cellFontSize(ctx.layout)
  const lineHeight = cellLineHeight(ctx.layout)
  // A narrower table keeps its width (percent of the line) and position
  const width = node.attrs?.width
  const box = width ? { width: `${width}%`, alignSelf: node.attrs?.align === 'center' ? ('center' as const) : node.attrs?.align === 'right' ? ('flex-end' as const) : ('flex-start' as const) } : {}
  return (
    <View style={{ marginBottom: TABLE.after, ...box, ...(borders ? { borderWidth: border.width, borderColor: border.color } : {}) }}>
      {slots.map((row, rowIndex) => (
        <View key={rowIndex} style={{ flexDirection: 'row', ...(node.content[rowIndex]?.attrs?.height ? { minHeight: node.content[rowIndex].attrs?.height } : {}) }} wrap={false}>
          {row.map((slot, slotIndex) => {
            const header = slot.cell.type === 'tableHeader'
            const background = slot.cell.attrs?.background ?? (header ? TABLE.headerBackground : undefined)
            const flex = widths.slice(slot.col, slot.col + slot.colspan).reduce((sum, width) => sum + width, 0)
            return (
              <View
                key={slotIndex}
                style={{
                  flex,
                  padding: TABLE.padding,
                  minHeight: TABLE.minHeight,
                  ...(background ? { backgroundColor: background } : {}),
                  ...(borders && slot.col > 0 ? { borderLeftWidth: border.width, borderLeftColor: border.color } : {}),
                  ...(borders && rowIndex > 0 && slot.first ? { borderTopWidth: border.width, borderTopColor: border.color } : {}),
                }}
              >
                {slot.first
                  ? slot.cell.content.map((child, childIndex) =>
                      child.type === 'paragraph' ? (
                        <Text
                          key={childIndex}
                          style={{ fontFamily: pdfFontFamily(ctx.layout.font), fontSize: size, ...formatStyle(child.attrs, ctx, { before: 0, after: 0, lineHeight }) }}
                        >
                          {child.content?.length ? <Inline nodes={child.content} ctx={ctx} base={{ family: ctx.layout.font, fontSize: size, bold: header }} /> : ' '}
                        </Text>
                      ) : (
                        <List key={childIndex} node={child} ctx={ctx} depth={1} />
                      )
                    )
                  : null}
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}

const IMAGE_ALIGN = { left: 'flex-start', right: 'flex-end' } as const

/**
 * A pricing table: items with their price, quantity, discount and amount, then the totals. Optional items have a box,
 * crossed when included. On a blank form, what the person filling in decides (quantities they may change, optional
 * items, and so the totals) is left empty to write in; fixed lines keep their amounts.
 */
function PricingTable({ node, ctx }: { node: DocPricingTable; ctx: Context }) {
  const field = ctx.fields.get(node.attrs.key)
  const options = field?.type === 'pricing' ? field : node.attrs
  const totals = pricingTotals(options, ctx.blank ? undefined : ctx.values[node.attrs.key])
  const font = pdfFontFamily(ctx.layout.font)
  const money = pdfFontFamily(moneyFont(ctx.layout.font))
  const size = cellFontSize(ctx.layout)
  const optional = options.items.some((item) => item.optional)
  const decided = (item: PricingItem) => !ctx.blank || (!item.optional && !item.editableQty)
  const variable = options.items.some((item) => !decided(item))
  const border = { width: TABLE.border, color: TABLE.borderColor }
  const cell = { paddingHorizontal: TABLE.padding, paddingVertical: 3, justifyContent: 'center' as const }
  const text = { fontFamily: font, fontSize: size, lineHeight: 1.2 }
  const amount = { fontFamily: money, fontSize: size, lineHeight: 1.2, textAlign: 'right' as const }
  const columns: Array<{ id: string; label: string; flex?: number; width?: number; right?: boolean }> = [
    ...(optional ? [{ id: 'box', label: '', width: PRICING.box }] : []),
    { id: 'item', label: 'Item', flex: PRICING.columns.item },
    { id: 'price', label: 'Unit price', flex: PRICING.columns.price, right: true },
    { id: 'qty', label: 'Qty', flex: PRICING.columns.qty, right: true },
    ...(options.discount ? [{ id: 'discount', label: 'Disc.', flex: PRICING.columns.discount, right: true }] : []),
    { id: 'amount', label: 'Amount', flex: PRICING.columns.amount, right: true },
  ]
  const width = (column: (typeof columns)[number]) => (column.width ? { width: column.width } : { flex: column.flex })
  const divider = (index: number) => (index > 0 ? { borderLeftWidth: border.width, borderLeftColor: border.color } : {})
  const summary: Array<[string, number, boolean?]> = [
    ['Subtotal', totals.subtotal],
    ...(options.discount ? ([['Discount', -totals.discount]] as Array<[string, number]>) : []),
    ...(options.tax ? ([[`${options.tax.label} (${formatQty(options.tax.rate)}%)`, totals.tax]] as Array<[string, number]>) : []),
    ['Total', totals.total, true],
  ]

  return (
    <View style={{ marginBottom: BLOCK_AFTER }}>
      <Text style={{ fontFamily: font, fontWeight: 'bold', fontSize: PRICING.labelSize, marginBottom: 3 }}>{node.attrs.label}</Text>
      <View style={{ borderWidth: border.width, borderColor: border.color }}>
        <View style={{ flexDirection: 'row', backgroundColor: TABLE.headerBackground }} wrap={false}>
          {columns.map((column, index) => (
            <View key={column.id} style={{ ...cell, ...width(column), ...divider(index) }}>
              <Text style={{ ...text, fontWeight: 'bold', textAlign: column.right ? 'right' : 'left' }}>{column.label}</Text>
            </View>
          ))}
        </View>
        {totals.lines.map((line) => {
          const known = decided(line.item)
          const muted = !ctx.blank && !line.included ? { color: '#9ca3af' } : {}
          return (
            <View key={line.item.id} style={{ flexDirection: 'row', borderTopWidth: border.width, borderTopColor: border.color, minHeight: TABLE.minHeight }} wrap={false}>
              {columns.map((column, index) => {
                const style = { ...cell, ...width(column), ...divider(index) }
                switch (column.id) {
                  case 'box':
                    return (
                      <View key={column.id} style={{ ...style, alignItems: 'center' }}>
                        {line.item.optional ? <Box size={8} checked={!ctx.blank && line.included} /> : null}
                      </View>
                    )
                  case 'item':
                    return (
                      <View key={column.id} style={style}>
                        <Text style={{ ...text, ...muted }}>{line.item.name}</Text>
                        {line.item.description ? <Text style={{ ...text, fontSize: Math.max(6, size - 1.5), color: PRICING.descriptionColor }}>{line.item.description}</Text> : null}
                      </View>
                    )
                  case 'price':
                    return (
                      <View key={column.id} style={style}>
                        <Text style={{ ...amount, ...muted }}>{formatCentavos(Math.round(line.item.price * 100))}</Text>
                      </View>
                    )
                  case 'qty':
                    return (
                      <View key={column.id} style={style}>
                        <Text style={{ ...text, ...muted, textAlign: 'right' }}>{ctx.blank && line.item.editableQty ? ' ' : formatQty(line.qty)}</Text>
                      </View>
                    )
                  case 'discount':
                    return (
                      <View key={column.id} style={style}>
                        <Text style={{ ...text, ...muted, textAlign: 'right' }}>{line.item.discount ? `${formatQty(line.item.discount)}%` : ' '}</Text>
                      </View>
                    )
                  default:
                    return (
                      <View key={column.id} style={style}>
                        <Text style={{ ...amount, ...muted }}>{!known ? ' ' : line.included ? formatCentavos(line.net) : '—'}</Text>
                      </View>
                    )
                }
              })}
            </View>
          )
        })}
      </View>
      <View style={{ alignSelf: 'flex-end', width: PRICING.totalsWidth, marginTop: 3 }} wrap={false}>
        {summary.map(([label, value, strong]) => (
          <View key={label} style={{ flexDirection: 'row', paddingVertical: 1.5, paddingHorizontal: TABLE.padding, ...(strong ? { borderTopWidth: border.width, borderTopColor: border.color, marginTop: 1 } : {}) }}>
            <Text style={{ ...text, flex: 1, textAlign: 'right', ...(strong ? { fontWeight: 'bold' } : { color: '#374151' }) }}>{label}</Text>
            {/* On a blank form the totals depend on the person filling in: a line to write them on */}
            <View style={{ width: '50%', marginLeft: 6, ...(variable ? { borderBottomWidth: 0.5, borderBottomColor: TABLE.borderColor } : {}) }}>
              <Text style={{ ...amount, ...(strong ? { fontWeight: 'bold' } : {}) }}>{variable ? ' ' : formatCentavos(value)}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

function FlowBlock({ node, ctx }: { node: DocFlowBlock; ctx: Context }) {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'bulletList':
    case 'orderedList':
      return <TextBlock node={node} ctx={ctx} />
    case 'table':
      return <Table node={node} ctx={ctx} />
    case 'image': {
      const data = ctx.images[node.attrs.src]
      if (!data) return null
      return (
        <View style={{ marginBottom: BLOCK_AFTER, alignItems: node.attrs.align ? IMAGE_ALIGN[node.attrs.align] : 'center' }} wrap={false}>
          <Image src={data} style={{ width: `${node.attrs.width ?? 100}%`, objectFit: 'contain' }} />
        </View>
      )
    }
    case 'longText': {
      const value = ctx.blank ? '' : typeof ctx.values[node.attrs.key] === 'string' ? (ctx.values[node.attrs.key] as string) : ''
      return (
        <View style={{ marginBottom: BLOCK_AFTER }} wrap={false}>
          <Text style={s.boxLabel}>{node.attrs.label}</Text>
          <Ruled value={value} lines={node.attrs.lines ?? 3} />
        </View>
      )
    }
    case 'acknowledgement':
      return (
        <View style={{ flexDirection: 'row', marginBottom: BLOCK_AFTER }} wrap={false}>
          <CheckBox checked={!ctx.blank && ctx.values[node.attrs.key] === true} />
          <Text style={{ fontFamily: pdfFontFamily(ctx.layout.font), fontSize: ctx.layout.fontSize, lineHeight: ctx.layout.lineHeight, flex: 1 }}>{node.attrs.statement}</Text>
        </View>
      )
    case 'signatureBlock': {
      const keys = signatureKeys(node.attrs.key)
      const signature = ctx.blank ? null : ctx.values[keys.signature]
      const name = ctx.blank ? '' : typeof ctx.values[keys.name] === 'string' ? (ctx.values[keys.name] as string) : ''
      const date = ctx.blank ? '' : formatFormDate(ctx.values[keys.date])
      return (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 10, marginBottom: 10 }} wrap={false}>
          <View style={{ width: '50%' }}>
            <Text style={s.signLabel}>{node.attrs.label}</Text>
            <View style={s.signSpace}>
              {typeof signature === 'string' && signature.startsWith('data:image/png;base64,') ? <Image src={signature} style={s.signImage} /> : null}
            </View>
            <Text style={s.signName}>{node.attrs.withName ? name || ' ' : ' '}</Text>
            <Text style={s.signCaption}>{node.attrs.caption || (node.attrs.withName ? 'Signature over Printed Name' : 'Signature')}</Text>
          </View>
          {node.attrs.withDate && (
            <View style={{ width: '25%', marginLeft: 24 }}>
              <Text style={s.signName}>{date || ' '}</Text>
              <Text style={s.signCaption}>Date</Text>
            </View>
          )}
        </View>
      )
    }
    case 'repeatingTable': {
      const value = ctx.blank ? [] : ctx.values[node.attrs.key]
      const rows = Array.isArray(value) ? value : []
      const count = Math.max(node.attrs.pdfRows, rows.length)
      const last = node.attrs.columns.length - 1
      return (
        <View style={{ marginBottom: BLOCK_AFTER }}>
          <Text style={s.boxLabel}>{node.attrs.label}</Text>
          <View style={[s.table, { marginTop: 3 }]}>
            <View style={{ flexDirection: 'row' }} wrap={false}>
              <Text style={[s.th, { width: 24 }]}>#</Text>
              {node.attrs.columns.map((column, index) => (
                <Text key={index} style={[s.th, { flex: 1 }, index === last ? { borderRightWidth: 0 } : {}]}>
                  {column.label}
                </Text>
              ))}
            </View>
            {Array.from({ length: count }, (_, rowIndex) => (
              <View key={rowIndex} style={s.tr} wrap={false}>
                <Text style={[s.td, { width: 24, textAlign: 'center' }]}>{rows[rowIndex] ? rowIndex + 1 : ''}</Text>
                {node.attrs.columns.map((_, index) => (
                  <Text key={index} style={[s.td, { flex: 1 }, index === last ? { borderRightWidth: 0 } : {}]}>
                    {rows[rowIndex]?.[`c${index + 1}`] ?? ''}
                  </Text>
                ))}
              </View>
            ))}
          </View>
        </View>
      )
    }
    case 'pricingTable':
      return <PricingTable node={node} ctx={ctx} />
    case 'notice':
      return (
        <View
          style={{
            backgroundColor: NOTICE.background,
            borderLeftWidth: NOTICE.border,
            borderLeftColor: NOTICE.borderColor,
            paddingVertical: NOTICE.paddingY,
            paddingHorizontal: NOTICE.paddingX,
            marginBottom: NOTICE.after,
          }}
          wrap={false}
        >
          {node.content.map((child, index) => (
            <TextBlock key={index} node={child} ctx={ctx} flush={index === node.content.length - 1} />
          ))}
        </View>
      )
    case 'horizontalRule':
      return <View style={{ borderBottomWidth: 0.75, borderBottomColor: NOTICE.borderColor, marginVertical: 6 }} />
  }
}

function Block({ node, ctx }: { node: DocBlock; ctx: Context }) {
  if (node.type === 'pageBreak') return <View break />
  if (node.type === 'columns') {
    return (
      <View style={{ flexDirection: 'row', marginBottom: 4 }}>
        {node.content.map((column, index) => (
          <View key={index} style={{ width: '50%', ...(index === 0 ? { paddingRight: 10 } : { paddingLeft: 10 }) }}>
            {column.content.map((child, childIndex) => (
              <FlowBlock key={childIndex} node={child} ctx={ctx} />
            ))}
          </View>
        ))}
      </View>
    )
  }
  return <FlowBlock node={node} ctx={ctx} />
}

/** A small box, crossed when checked (free checkboxes and Yes / No). */
function Box({ size, checked }: { size: number; checked: boolean }) {
  const inner = Math.max(2, size - 2)
  return (
    <View style={{ width: size, height: size, borderWidth: 0.75, borderColor: LINE, alignItems: 'center', justifyContent: 'center' }}>
      {checked ? (
        <Svg width={inner} height={inner} viewBox={`0 0 ${inner} ${inner}`}>
          <SvgLine x1={0.6} y1={0.6} x2={inner - 0.6} y2={inner - 0.6} strokeWidth={1.1} stroke={LINE} />
          <SvgLine x1={inner - 0.6} y1={0.6} x2={0.6} y2={inner - 0.6} strokeWidth={1.1} stroke={LINE} />
        </Svg>
      ) : null}
    </View>
  )
}

/** A free-placed field: a box at its position in its block, the answer in it (or the empty line/box when blank). */
function Floating({ item, ctx, offset }: { item: FloatingField; ctx: Context; offset: number }) {
  const field = ctx.fields.get(item.attrs.key)
  const raw = ctx.blank ? undefined : ctx.values[item.attrs.key]
  const value = ctx.blank || !field ? '' : formatFormValue(field, raw)
  const size = item.attrs.fontSize ?? ctx.layout.fontSize
  const font = { fontFamily: pdfFontFamily(ctx.layout.font), fontSize: size }
  const box = { position: 'absolute' as const, left: item.x, top: item.y + offset, width: item.w, height: item.h }
  switch (item.kind) {
    case 'checkbox':
      return (
        <View style={box}>
          <Box size={Math.max(6, Math.min(item.w, item.h))} checked={raw === true} />
        </View>
      )
    case 'yes_no': {
      const boxSize = Math.max(6, Math.min(9, item.h - 4))
      return (
        <View style={{ ...box, flexDirection: 'row', alignItems: 'center' }}>
          {(['yes', 'no'] as const).map((choice) => (
            <View key={choice} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 8 }}>
              <Box size={boxSize} checked={raw === choice} />
              <Text style={{ ...font, marginLeft: 3 }}>{choice === 'yes' ? 'Yes' : 'No'}</Text>
            </View>
          ))}
        </View>
      )
    }
    case 'signature':
      return (
        <View style={{ ...box, borderBottomWidth: 0.75, borderBottomColor: LINE, justifyContent: 'flex-end', alignItems: 'center' }}>
          {typeof raw === 'string' && raw.startsWith('data:image/png;base64,') ? <Image src={raw} style={{ maxWidth: item.w, maxHeight: item.h - 2, objectFit: 'contain' }} /> : null}
        </View>
      )
    case 'longText':
      return (
        <View style={{ ...box, borderWidth: 0.75, borderColor: LINE, padding: 3 }}>
          <Text style={{ ...font, lineHeight: ctx.layout.lineHeight }}>{value}</Text>
        </View>
      )
    default:
      return (
        <View style={{ ...box, borderBottomWidth: 0.75, borderBottomColor: LINE, justifyContent: 'flex-end', paddingHorizontal: 1 }}>
          <Text style={{ ...font, lineHeight: 1.15 }}>{value}</Text>
        </View>
      )
  }
}

/** Header or footer text, repeated on every page with the page numbers filled in. */
function PageLine({ line, ctx, title, position }: { line: HeaderFooter; ctx: Context; title: string; position: { top?: number; bottom?: number } }) {
  const { margins } = ctx.layout
  return (
    <View fixed style={{ position: 'absolute', left: margins.left, right: margins.right, flexDirection: 'row', ...position }}>
      {(['left', 'center', 'right'] as const).map((side) => (
        <Text
          key={side}
          style={{ flex: 1, textAlign: side, fontFamily: pdfFontFamily(ctx.layout.font), fontSize: HEADER_STYLE.fontSize, color: HEADER_STYLE.color }}
          render={({ pageNumber, totalPages }) =>
            line[side] ? fillHeaderText(line[side] as string, { page: pageNumber, pages: totalPages, form: title, controlNo: ctx.blank || !ctx.controlNo ? '' : ctx.controlNo }) : ''
          }
        />
      ))}
    </View>
  )
}

/** A document form on its page(s), with the letterhead, the control number, the header and the footer. */
export function DocumentForm({ schema, values, branding, logo, meta, blank = false, images = {} }: FormPdfProps) {
  const document = schema.document
  const layout = layoutOf(document)
  const ctx: Context = {
    values,
    blank,
    fields: new Map(schema.fields.map((field) => [field.key, field])),
    controlNo: meta.controlNo,
    images,
    layout,
  }
  const { margins } = layout
  const content = document?.content ?? []
  const floating = document ? floatingByAnchor(document) : new Map<string, FloatingField[]>()
  const footer = hasHeaderText(layout.footer) ? layout.footer : null
  return (
    <Page
      size={schema.page.size}
      orientation={schema.page.orientation}
      style={{ fontFamily: pdfFontFamily(layout.font), fontSize: 9, color: '#111827', paddingTop: margins.top, paddingRight: margins.right, paddingBottom: margins.bottom, paddingLeft: margins.left }}
    >
      {hasHeaderText(layout.header) && <PageLine line={layout.header} ctx={ctx} title={meta.title} position={{ top: headerTop(margins) }} />}
      <Letterhead branding={branding} logo={logo} />
      {/* The document carries its own title; only the control number is added, on the right */}
      {schema.serial ? <TitleRow title="" serialLabel={schema.serial.label} serial={blank ? null : meta.controlNo} /> : <View style={{ height: 8 }} />}
      {content.map((node, index) => {
        const id = (node.attrs as { id?: string } | undefined)?.id
        const items = id ? floating.get(id) : undefined
        if (!items?.length) return <Block key={index} node={node} ctx={ctx} />
        // Free fields are placed from the block's top (the block's own top margin sits inside this frame)
        const offset = blockMarginTop(node)
        const last = index === content.length - 1
        const bottom = Math.max(...items.map((item) => item.y + item.h + offset))
        return (
          <View key={index} style={{ position: 'relative', ...(last ? { minHeight: bottom } : {}) }} wrap={node.type === 'table' ? undefined : false}>
            <Block node={node} ctx={ctx} />
            {items.map((item) => (
              <Floating key={item.attrs.key} item={item} ctx={ctx} offset={offset} />
            ))}
          </View>
        )
      })}
      {footer && <PageLine line={footer} ctx={ctx} title={meta.title} position={{ bottom: footerBottom(margins) }} />}
      <Footer meta={meta} blank={blank} style={{ left: margins.left, right: margins.right, ...(footer ? { bottom: 6 } : {}) }} />
    </Page>
  )
}
