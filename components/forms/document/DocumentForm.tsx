'use client'

import React, { useEffect, useState } from 'react'
import { AlertTriangle, FileText, List as ListIcon, PenLine } from 'lucide-react'
import FormRenderer, { FieldInput, SignatureField, TableField } from '@/components/forms/FormRenderer'
import Modal from '@/components/ui/Modal'
import { PREFILL_LABELS } from '@/lib/forms/builder'
import {
  floatingByAnchor,
  pricingColumns,
  signatureKeys,
  tableColumnWidths,
  tableSlots,
  tokenKey,
  upgradeDocument,
  type DocBlock,
  type DocBlockFormat,
  type DocFlowBlock,
  type DocInline,
  type DocList,
  type DocMark,
  type DocParagraph,
  type DocTable,
  type DocTableCell,
  type DocTextBlock,
  type FieldSize,
  type FloatingField,
  type InlineFieldAttrs,
} from '@/lib/forms/document'
import { DEFAULT_HIGHLIGHT, INDENT_STEP, INLINE_WIDTHS, PRICING, PX_PER_PT, layoutOf, paperPt, paperVars, pt } from '@/lib/forms/document-style'
import { formatFormValue } from '@/lib/forms/format'
import { formatCentavos, formatQty, pricingTotals, qtyLimits, typedQty, withPricingAnswer, type PricingRole, type PricingTotals as PricingTotalsResult } from '@/lib/forms/pricing'
import { isRequired, type FormData, type FormField, type FormSchema, type FormValue } from '@/lib/forms/schema'
import { fileRouteUrl } from '@/lib/storage-urls'
import { cn } from '@/lib/utils'
import { ScaledPaper } from './PaperPage'

/**
 * A document form on screen (D38): the document as written, on its page (same fonts, margins and sizes as the PDF,
 * components/pdf/forms/DocumentFormPdf.tsx), with the answers in place and free fields where they were placed.
 * `editable` picks whose fields can be filled — the tenant's (filling in), the staff's (deciding) or none (viewing);
 * the other side's fields show their values. Phones get a list of the fields instead (the page can be shown too).
 */

interface Props {
  schema: FormSchema
  values: FormData
  onChange?: (key: string, value: FormValue) => void
  errors?: Record<string, string>
  editable: 'tenant' | 'staff' | 'none'
  idPrefix: string
  /** The form's control number, where the document shows it. */
  controlNo?: string | null
}

interface Context {
  values: FormData
  errors: Record<string, string>
  editable: Props['editable']
  fields: Map<string, FormField>
  onChange?: Props['onChange']
  idPrefix: string
  controlNo: string | null
}

const INLINE_INPUT = 'inline-block max-w-full rounded border px-1.5 py-0 align-baseline text-[0.95em] leading-[1.35] text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'
const ALIGN = { left: 'left', center: 'center', right: 'right', justify: 'justify' } as const

/** Whether the viewer fills this field now. */
function canEdit(ctx: Context, field: FormField | undefined) {
  if (!field || !ctx.onChange || ctx.editable === 'none') return false
  return (field.filledBy === 'staff' ? 'staff' : 'tenant') === ctx.editable
}

function fieldId(ctx: Context, key: string) {
  return `${ctx.idPrefix}-${key}`
}

const widthOf = (size: FieldSize = 'medium') => pt(INLINE_WIDTHS[size])

function ReadValue({ field, value, size = 'medium' }: { field: FormField | undefined; value: FormValue | undefined; size?: FieldSize }) {
  const text = field ? formatFormValue(field, value) : ''
  return text ? (
    <span className="whitespace-pre-line border-b border-gray-400 px-1 font-medium text-gray-900">{text}</span>
  ) : (
    <span className="inline-block border-b border-gray-300 align-baseline" style={{ width: widthOf(size) }} aria-label={field ? `${field.label}: not filled` : undefined}>
      &nbsp;
    </span>
  )
}

function InlineField({ attrs, ctx }: { attrs: InlineFieldAttrs; ctx: Context }) {
  const field = ctx.fields.get(attrs.key)
  const value = ctx.values[attrs.key]
  if (!canEdit(ctx, field) || !field) return <ReadValue field={field} value={value} size={attrs.size} />
  const id = fieldId(ctx, attrs.key)
  const error = ctx.errors[attrs.key]
  const border = error ? 'border-red-400 bg-red-50' : 'border-gray-300 bg-white'
  const required = isRequired(field, ctx.values)
  const common = { id, 'aria-label': attrs.label, 'aria-invalid': Boolean(error) || undefined, 'aria-required': required || undefined, title: error ?? attrs.help ?? attrs.label }
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
  const set = (next: FormValue) => ctx.onChange?.(attrs.key, next)

  switch (attrs.kind) {
    case 'text':
      return (
        <input
          {...common}
          type={attrs.format === 'email' ? 'email' : attrs.format === 'phone' ? 'tel' : 'text'}
          className={cn(INLINE_INPUT, border)}
          style={{ width: widthOf(attrs.size) }}
          value={text}
          maxLength={200}
          placeholder={attrs.label}
          onChange={(event) => set(event.target.value)}
        />
      )
    case 'number':
      return (
        <input
          {...common}
          type="number"
          className={cn(INLINE_INPUT, border)}
          style={{ width: widthOf(attrs.size ?? 'short') }}
          value={text}
          min={attrs.min}
          max={attrs.max}
          step={attrs.integer ? 1 : 'any'}
          onChange={(event) => set(event.target.value === '' ? null : Number(event.target.value))}
        />
      )
    case 'date':
    case 'time':
    case 'datetime':
      return <input {...common} type={attrs.kind === 'datetime' ? 'datetime-local' : attrs.kind} className={cn(INLINE_INPUT, border)} value={text} onChange={(event) => set(event.target.value)} />
    case 'select':
      return (
        <select {...common} className={cn(INLINE_INPUT, border, 'pr-6')} value={text} onChange={(event) => set(event.target.value)}>
          <option value="">{attrs.label}…</option>
          {(field.type === 'select' ? field.options : []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )
    case 'yes_no':
      return (
        <span role="radiogroup" aria-label={attrs.label} className={cn('inline-flex items-center gap-3 rounded border px-1.5 align-baseline', border)} title={common.title}>
          {(['yes', 'no'] as const).map((choice) => (
            <label key={choice} className="inline-flex items-center gap-1 text-[0.95em] text-gray-800">
              <input type="radio" name={id} className="text-green-600 focus:ring-green-500" checked={value === choice} onChange={() => set(choice)} />
              {choice === 'yes' ? 'Yes' : 'No'}
            </label>
          ))}
        </span>
      )
  }
}

/** A run of text with its marks (bold, italic, underline, strikethrough, raised/lowered, highlight, font, size, colour). */
function Marked({ text, marks }: { text: string; marks: DocMark[] | undefined }) {
  let content: React.ReactNode = text
  if (!marks?.length) return <>{content}</>
  const has = (type: string) => marks.some((mark) => mark.type === type)
  if (has('superscript')) content = <sup>{content}</sup>
  else if (has('subscript')) content = <sub>{content}</sub>
  if (has('strike')) content = <s>{content}</s>
  if (has('underline')) content = <u>{content}</u>
  if (has('italic')) content = <em>{content}</em>
  if (has('bold')) content = <strong className="font-bold">{content}</strong>
  const style = marks.find((mark): mark is Extract<DocMark, { type: 'textStyle' }> => mark.type === 'textStyle')?.attrs
  if (style) {
    content = (
      <span style={{ ...(style.fontFamily ? { fontFamily: `'${style.fontFamily}'` } : {}), ...(style.fontSize ? { fontSize: style.fontSize } : {}), ...(style.color ? { color: style.color } : {}) }}>
        {content}
      </span>
    )
  }
  const highlight = marks.find((mark): mark is Extract<DocMark, { type: 'highlight' }> => mark.type === 'highlight')
  if (highlight) content = <mark style={{ backgroundColor: highlight.attrs?.color ?? DEFAULT_HIGHLIGHT }}>{content}</mark>
  return <>{content}</>
}

function Inline({ nodes, ctx }: { nodes: DocInline[] | undefined; ctx: Context }) {
  return (
    <>
      {(nodes ?? []).map((node, index) => {
        switch (node.type) {
          case 'text':
            return <Marked key={index} text={node.text} marks={node.marks} />
          case 'hardBreak':
            return <br key={index} />
          case 'field':
            return (
              <span key={index} className="mx-0.5">
                <InlineField attrs={node.attrs} ctx={ctx} />
              </span>
            )
          case 'token': {
            const value = ctx.values[tokenKey(node.attrs.binding)]
            return typeof value === 'string' && value ? (
              <span key={index} className="font-medium">
                {value}
              </span>
            ) : (
              <span key={index} className="text-gray-400">
                [{PREFILL_LABELS[node.attrs.binding]}]
              </span>
            )
          }
          case 'controlNo':
            return (
              <span key={index} className="font-bold text-red-700">
                {ctx.controlNo ?? '—'}
              </span>
            )
        }
      })}
    </>
  )
}

/** Paragraph formatting as inline styles (the page's CSS gives the defaults). */
function formatStyle(format: DocBlockFormat | undefined): React.CSSProperties {
  return {
    ...(format?.lineHeight ? { lineHeight: format.lineHeight } : {}),
    ...(format?.spaceBefore !== undefined ? { marginTop: pt(format.spaceBefore) } : {}),
    ...(format?.spaceAfter !== undefined ? { marginBottom: pt(format.spaceAfter) } : {}),
    ...(format?.indent ? { marginLeft: pt(format.indent * INDENT_STEP) } : {}),
    ...(format?.textAlign ? { textAlign: ALIGN[format.textAlign] } : {}),
  }
}

function Paragraph({ node, ctx }: { node: DocParagraph; ctx: Context }) {
  return (
    <p style={formatStyle(node.attrs)}>
      <Inline nodes={node.content} ctx={ctx} />
    </p>
  )
}

function List({ node, ctx }: { node: DocList; ctx: Context }) {
  const Tag = node.type === 'orderedList' ? 'ol' : 'ul'
  return (
    <Tag start={node.type === 'orderedList' ? node.attrs?.start : undefined}>
      {node.content.map((item, index) => (
        <li key={index}>{item.content.map((child, childIndex) => (child.type === 'paragraph' ? <Paragraph key={childIndex} node={child} ctx={ctx} /> : <List key={childIndex} node={child} ctx={ctx} />))}</li>
      ))}
    </Tag>
  )
}

function TextBlock({ node, ctx }: { node: DocTextBlock; ctx: Context }) {
  if (node.type === 'paragraph') return <Paragraph node={node} ctx={ctx} />
  if (node.type === 'heading') {
    // Headings of the form sit under the page's own title: one level down in the page outline
    const Tag = `h${node.attrs.level + 1}` as 'h2' | 'h3' | 'h4'
    return (
      <Tag className={`doc-h${node.attrs.level}`} style={formatStyle(node.attrs)}>
        <Inline nodes={node.content} ctx={ctx} />
      </Tag>
    )
  }
  return <List node={node} ctx={ctx} />
}

/** What a pricing table shows from the answers: its field, the counted lines by item id, the column of each type. */
function pricingOf(node: DocTable, ctx: Context) {
  const key = node.attrs?.pricing?.key
  const field = key ? ctx.fields.get(key) : undefined
  if (!key || !field || field.type !== 'pricing') return null
  const value = ctx.values[key]
  const totals = pricingTotals(field, value)
  const columns = pricingColumns(node)
  const roleAt = new Map(Object.entries(columns).map(([role, col]) => [col as number, role as PricingRole]))
  return { key, field, value, totals, lines: new Map(totals.lines.map((line) => [line.item.id, line])), roleAt, editable: canEdit(ctx, field) }
}

/** The totals under a pricing table. */
function PricingTotals({ field, totals }: { field: Extract<FormField, { type: 'pricing' }>; totals: PricingTotalsResult }) {
  const lines: Array<[string, number, boolean]> = [
    ['Subtotal', totals.subtotal, false],
    ...(field.discount ? ([['Discount', -totals.discount, false]] as Array<[string, number, boolean]>) : []),
    ...(field.tax ? ([[`${field.tax.label} (${formatQty(field.tax.rate)}%)`, totals.tax, false]] as Array<[string, number, boolean]>) : []),
    ['Total', totals.total, true],
  ]
  return (
    <div className="doc-pricing-totals">
      {lines.map(([label, amount, strong]) => (
        <div key={label} className="doc-pricing-line" {...(strong ? { 'data-total': '' } : {})}>
          <span>{label}</span>
          <span>{formatCentavos(amount)}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * A table: its width and position (a narrower one), column widths, merged cells, row heights, cell colours. A
 * pricing table shows its items as written, with the counted amounts, an input for the quantities the person filling
 * in may change, a box before optional items, and the totals under it.
 */
function Table({ node, ctx }: { node: DocTable; ctx: Context }) {
  const widths = tableColumnWidths(node)
  const total = widths.reduce((sum, width) => sum + width, 0) || 1
  const width = node.attrs?.width
  const align = node.attrs?.align
  const box: React.CSSProperties | undefined = width ? { width: `${width}%`, marginLeft: align ? 'auto' : undefined, marginRight: align === 'center' ? 'auto' : undefined } : undefined
  const pricing = node.attrs?.pricing ? pricingOf(node, ctx) : null
  // The column of each cell (cells come in column order)
  const columnsOf = tableSlots(node).map((row) => row.filter((slot) => slot.first).map((slot) => slot.col))

  function pricedCell(rowIndex: number, cellIndex: number, cell: DocTableCell): React.ReactNode | null {
    if (!pricing || rowIndex === 0) return null
    const id = node.content[rowIndex].attrs?.item?.id
    const line = id ? pricing.lines.get(id) : undefined
    const role = pricing.roleAt.get(columnsOf[rowIndex]?.[cellIndex] ?? -1)
    if (!line || !role) return null
    const first = cell.content[0]?.type === 'paragraph' ? cell.content[0] : undefined
    const text = (value: string) => <Paragraph node={{ type: 'paragraph', ...(first?.attrs ? { attrs: first.attrs } : {}), content: [{ type: 'text', text: value }] }} ctx={ctx} />
    const inputId = `${fieldId(ctx, pricing.key)}-${line.item.id}`
    const set = (patch: Partial<Record<'qty' | 'include', string>>) => ctx.onChange?.(pricing.key, withPricingAnswer(pricing.field, pricing.value, line.item.id, patch))
    switch (role) {
      case 'amount':
        return text(line.included ? formatCentavos(line.net) : '—')
      case 'qty': {
        if (!line.item.editableQty) return null
        if (!pricing.editable) return text(formatQty(line.qty))
        const limits = qtyLimits(line.item)
        return (
          <p style={{ textAlign: first?.attrs?.textAlign ?? 'right' }}>
            <input
              id={inputId}
              type="number"
              className={cn(INLINE_INPUT, 'w-20 text-right', ctx.errors[pricing.key] ? 'border-red-400 bg-red-50' : 'border-gray-300 bg-white')}
              value={typedQty(pricing.field, pricing.value, line.item.id)}
              min={limits.min}
              max={limits.max}
              step="any"
              inputMode="decimal"
              disabled={!line.included}
              aria-label={`Quantity of ${line.item.name} (${formatQty(limits.min)} to ${formatQty(limits.max)})`}
              onChange={(event) => set({ qty: event.target.value })}
            />
          </p>
        )
      }
      case 'item': {
        if (!line.item.optional) return null
        return (
          <div className="flex items-start gap-1.5">
            <input
              id={`${inputId}-include`}
              type="checkbox"
              className="mt-[0.2em] rounded-sm border-gray-500 text-green-600 focus:ring-green-500"
              checked={line.included}
              disabled={!pricing.editable}
              aria-label={`Include ${line.item.name}`}
              onChange={(event) => set({ include: event.target.checked ? 'yes' : 'no' })}
            />
            <div className="min-w-0 flex-1">
              {cell.content.map((child, childIndex) => (child.type === 'paragraph' ? <Paragraph key={childIndex} node={child} ctx={ctx} /> : <List key={childIndex} node={child} ctx={ctx} />))}
            </div>
          </div>
        )
      }
      default:
        return null
    }
  }

  return (
    <div className="doc-table" style={box} {...(pricing ? { id: fieldId(ctx, pricing.key), tabIndex: -1 } : {})}>
      <table data-borders={node.attrs?.borders === 'none' ? 'none' : undefined}>
        <colgroup>
          {widths.map((columnWidth, index) => (
            <col key={index} style={{ width: `${(columnWidth / total) * 100}%` }} />
          ))}
        </colgroup>
        <tbody>
          {node.content.map((row, rowIndex) => {
            const line = pricing && row.attrs?.item ? pricing.lines.get(row.attrs.item.id) : undefined
            const style: React.CSSProperties = { ...(row.attrs?.height ? { height: pt(row.attrs.height) } : {}), ...(line && !line.included ? { color: PRICING.excludedColor } : {}) }
            return (
              <tr key={rowIndex} style={Object.keys(style).length ? style : undefined}>
                {row.content.map((cell, cellIndex) => {
                  const Cell = cell.type === 'tableHeader' ? 'th' : 'td'
                  return (
                    <Cell key={cellIndex} colSpan={cell.attrs?.colspan} rowSpan={cell.attrs?.rowspan} style={cell.attrs?.background ? { backgroundColor: cell.attrs.background } : undefined}>
                      {pricedCell(rowIndex, cellIndex, cell) ??
                        cell.content.map((child, childIndex) => (child.type === 'paragraph' ? <Paragraph key={childIndex} node={child} ctx={ctx} /> : <List key={childIndex} node={child} ctx={ctx} />))}
                    </Cell>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      {pricing && (
        <>
          <PricingTotals field={pricing.field} totals={pricing.totals} />
          <FieldError ctx={ctx} keys={[pricing.key]} />
        </>
      )}
    </div>
  )
}

function FieldError({ ctx, keys }: { ctx: Context; keys: string[] }) {
  const message = keys.map((key) => ctx.errors[key]).find(Boolean)
  return message ? (
    <div className="mt-1 text-xs font-medium text-red-600" role="alert">
      {message}
    </div>
  ) : null
}

function BlockLabel({ field, ctx }: { field: FormField | undefined; ctx: Context }) {
  if (!field) return null
  const required = canEdit(ctx, field) && isRequired(field, ctx.values)
  return (
    <div className="mb-1 text-sm font-medium text-gray-800">
      {field.label}
      {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      {field.filledBy === 'staff' && <span className="ml-1.5 text-xs font-normal text-gray-400">(property management)</span>}
    </div>
  )
}

const IMAGE_JUSTIFY = { left: 'flex-start', right: 'flex-end' } as const

function FlowBlock({ node, ctx }: { node: DocFlowBlock; ctx: Context }) {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'bulletList':
    case 'orderedList':
      return <TextBlock node={node} ctx={ctx} />
    case 'table':
      return <Table node={node} ctx={ctx} />
    case 'image':
      return (
        <div className="flex" style={{ justifyContent: node.attrs.align ? IMAGE_JUSTIFY[node.attrs.align] : 'center', marginBottom: pt(8) }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fileRouteUrl(node.attrs.src)} alt={node.attrs.alt ?? ''} style={{ width: `${node.attrs.width ?? 100}%` }} />
        </div>
      )
    case 'longText':
    case 'acknowledgement': {
      const field = ctx.fields.get(node.attrs.key)
      if (!field) return null
      const editable = canEdit(ctx, field)
      return (
        <div style={{ marginBottom: pt(8) }}>
          {node.type === 'longText' && <BlockLabel field={field} ctx={ctx} />}
          {editable || node.type === 'acknowledgement' ? (
            <FieldInput field={field} value={ctx.values[field.key]} onChange={(value) => ctx.onChange?.(field.key, value)} disabled={!editable} id={fieldId(ctx, field.key)} invalid={Boolean(ctx.errors[field.key])} />
          ) : (
            <div className="min-h-[2.25rem] whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">{formatFormValue(field, ctx.values[field.key]) || <span className="text-gray-400">—</span>}</div>
          )}
          <FieldError ctx={ctx} keys={[field.key]} />
        </div>
      )
    }
    case 'signatureBlock': {
      const keys = signatureKeys(node.attrs.key)
      const signature = ctx.fields.get(keys.signature)
      const name = node.attrs.withName ? ctx.fields.get(keys.name) : undefined
      const date = node.attrs.withDate ? ctx.fields.get(keys.date) : undefined
      if (!signature) return null
      const editable = canEdit(ctx, signature)
      return (
        <div className="rounded-lg border border-gray-200 p-3" style={{ margin: `${pt(10)} 0` }}>
          <BlockLabel field={signature} ctx={ctx} />
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-[16rem] flex-1">
              <SignatureField value={ctx.values[keys.signature]} onChange={(value) => ctx.onChange?.(keys.signature, value)} disabled={!editable} />
            </div>
            {name && (
              <label className="text-xs font-medium text-gray-600">
                Printed name
                <span className="mt-1 block">
                  {canEdit(ctx, name) ? (
                    <input id={fieldId(ctx, keys.name)} className={cn(INLINE_INPUT, ctx.errors[keys.name] ? 'border-red-400 bg-red-50' : 'border-gray-300', 'w-56')} value={typeof ctx.values[keys.name] === 'string' ? (ctx.values[keys.name] as string) : ''} maxLength={120} onChange={(event) => ctx.onChange?.(keys.name, event.target.value)} />
                  ) : (
                    <ReadValue field={name} value={ctx.values[keys.name]} />
                  )}
                </span>
              </label>
            )}
            {date && (
              <label className="text-xs font-medium text-gray-600">
                Date
                <span className="mt-1 block">
                  {canEdit(ctx, date) ? (
                    <input id={fieldId(ctx, keys.date)} type="date" className={cn(INLINE_INPUT, ctx.errors[keys.date] ? 'border-red-400 bg-red-50' : 'border-gray-300')} value={typeof ctx.values[keys.date] === 'string' ? (ctx.values[keys.date] as string) : ''} onChange={(event) => ctx.onChange?.(keys.date, event.target.value)} />
                  ) : (
                    <ReadValue field={date} value={ctx.values[keys.date]} size="short" />
                  )}
                </span>
              </label>
            )}
          </div>
          {node.attrs.caption && <div className="mt-1 text-xs text-gray-500">{node.attrs.caption}</div>}
          <FieldError ctx={ctx} keys={[keys.signature, keys.name, keys.date]} />
        </div>
      )
    }
    case 'repeatingTable': {
      const field = ctx.fields.get(node.attrs.key)
      if (!field || field.type !== 'table') return null
      return (
        <div style={{ marginBottom: pt(8) }}>
          <BlockLabel field={field} ctx={ctx} />
          <TableField field={field} value={ctx.values[field.key]} onChange={(rows) => ctx.onChange?.(field.key, rows)} disabled={!canEdit(ctx, field)} idPrefix={ctx.idPrefix} />
          <FieldError ctx={ctx} keys={[field.key]} />
        </div>
      )
    }
    case 'notice':
      return (
        <div className="doc-notice">
          {node.content.map((child, index) => (
            <TextBlock key={index} node={child} ctx={ctx} />
          ))}
        </div>
      )
    case 'horizontalRule':
      return <hr />
  }
}

function Block({ node, ctx }: { node: DocBlock; ctx: Context }) {
  if (node.type === 'pageBreak') {
    return (
      <div className="my-4 flex items-center gap-3 text-[11px] uppercase tracking-wide text-gray-300" aria-hidden="true">
        <span className="h-px flex-1 border-t border-dashed border-gray-300" /> New page <span className="h-px flex-1 border-t border-dashed border-gray-300" />
      </div>
    )
  }
  if (node.type === 'columns') {
    return (
      <div className="doc-columns">
        {node.content.map((column, index) => (
          <div key={index} className="doc-column">
            {column.content.map((child, childIndex) => (
              <FlowBlock key={childIndex} node={child} ctx={ctx} />
            ))}
          </div>
        ))}
      </div>
    )
  }
  return <FlowBlock node={node} ctx={ctx} />
}

// ── Free fields ─────────────────────────────────────────────────────────────

const BOX_INPUT = 'h-full w-full min-w-0 border-0 border-b bg-white/60 px-1 py-0 text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500'

/** A free-placed field: an input at its place on the page (or its answer when the viewer doesn't fill it). */
function FloatingInput({ item, ctx, fontSize }: { item: FloatingField; ctx: Context; fontSize: number }) {
  const [signing, setSigning] = useState(false)
  const field = ctx.fields.get(item.attrs.key)
  const key = item.attrs.key
  const value = ctx.values[key]
  const editable = canEdit(ctx, field)
  const error = ctx.errors[key]
  const id = fieldId(ctx, key)
  const label = item.attrs.label
  const set = (next: FormValue) => ctx.onChange?.(key, next)
  const text = typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
  const border = error ? 'border-red-500 bg-red-50/80' : 'border-gray-500'
  const box: React.CSSProperties = { position: 'absolute', left: pt(item.x), top: pt(item.y), width: pt(item.w), height: pt(item.h), fontSize: pt(item.attrs.fontSize ?? fontSize), lineHeight: 1.15 }
  const common = { id, 'aria-label': label, 'aria-invalid': Boolean(error) || undefined, title: error ?? item.attrs.help ?? label }

  if (!field) return null
  if (item.kind === 'checkbox') {
    const side = Math.min(item.w, item.h)
    return (
      <span style={box} className="flex items-center justify-center" title={common.title}>
        <input {...common} type="checkbox" disabled={!editable} checked={value === true} onChange={(event) => set(event.target.checked)} className={cn('rounded-sm border-gray-500 text-green-600 focus:ring-green-500', error && 'border-red-500')} style={{ width: pt(side), height: pt(side) }} />
      </span>
    )
  }
  if (item.kind === 'signature') {
    const signature = typeof value === 'string' && value.startsWith('data:image/png;base64,') ? value : null
    // Unsigned and to be signed by the viewer: a box with a pen, like PandaDoc's; signed: the signature on its line
    const toSign = editable && !signature
    return (
      <span
        style={box}
        className={cn(
          'flex items-end justify-center',
          toSign ? cn('rounded-[3px] border', error ? 'border-red-500 bg-red-50/80' : 'border-green-600/60 bg-green-50/80') : cn('border-b', border)
        )}
      >
        {signature ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={signature} alt={`${label}: signed`} className="max-h-full max-w-full object-contain" />
        ) : null}
        {editable && (
          <button
            type="button"
            id={id}
            className={cn('absolute inset-0 flex items-center justify-center gap-1.5 px-1 text-[11px] font-semibold', signature ? 'opacity-0 hover:bg-white/70 hover:opacity-100' : 'text-green-800 hover:bg-green-100/70')}
            onClick={() => setSigning(true)}
            title={common.title}
          >
            <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> <span className="truncate">{signature ? 'Sign again' : label}</span>
          </button>
        )}
        <Modal open={signing} onClose={() => setSigning(false)} title={label} size="md">
          <SignatureField value={value} onChange={(next) => set(next)} disabled={false} />
          <div className="mt-3 flex justify-end">
            <button type="button" className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800" onClick={() => setSigning(false)}>
              Done
            </button>
          </div>
        </Modal>
      </span>
    )
  }
  if (!editable) {
    return (
      <span style={box} className={cn('flex overflow-hidden px-1', item.kind === 'longText' ? 'items-start whitespace-pre-line border' : 'items-end border-b', 'border-gray-400')}>
        <span className="truncate font-medium text-gray-900">{formatFormValue(field, value)}</span>
      </span>
    )
  }
  switch (item.kind) {
    case 'longText':
      return <textarea {...common} style={box} className={cn('resize-none rounded-sm border bg-white/60 p-1 text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500', border)} value={text} maxLength={4000} onChange={(event) => set(event.target.value)} />
    case 'select':
      return (
        <select {...common} style={box} className={cn(BOX_INPUT, border)} value={text} onChange={(event) => set(event.target.value)}>
          <option value="">{label}…</option>
          {(field.type === 'select' ? field.options : []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )
    case 'yes_no':
      return (
        <span style={box} role="radiogroup" aria-label={label} className={cn('flex items-center gap-2 border-b px-1', border)} title={common.title}>
          {(['yes', 'no'] as const).map((choice) => (
            <label key={choice} className="inline-flex items-center gap-1">
              <input type="radio" name={id} className="h-3 w-3 text-green-600 focus:ring-green-500" checked={value === choice} onChange={() => set(choice)} />
              {choice === 'yes' ? 'Yes' : 'No'}
            </label>
          ))}
        </span>
      )
    case 'number':
      return <input {...common} style={box} type="number" className={cn(BOX_INPUT, border)} value={text} min={item.attrs.min} max={item.attrs.max} step={item.attrs.integer ? 1 : 'any'} onChange={(event) => set(event.target.value === '' ? null : Number(event.target.value))} />
    case 'date':
    case 'time':
    case 'datetime':
      return <input {...common} style={box} type={item.kind === 'datetime' ? 'datetime-local' : item.kind} className={cn(BOX_INPUT, border)} value={text} onChange={(event) => set(event.target.value)} />
    default:
      return (
        <input
          {...common}
          style={box}
          type={item.attrs.format === 'email' ? 'email' : item.attrs.format === 'phone' ? 'tel' : 'text'}
          className={cn(BOX_INPUT, border)}
          value={text}
          maxLength={200}
          placeholder={label}
          onChange={(event) => set(event.target.value)}
        />
      )
  }
}

/** The document on its page: blocks in order, free fields in their blocks. */
function PageView({ schema, ctx }: { schema: FormSchema; ctx: Context }) {
  // Stored versions from before pricing tables were tables show them as tables
  const document = schema.document ? upgradeDocument(schema.document) : undefined
  const layout = layoutOf(document)
  const paper = paperPt(schema.page)
  const floating = document ? floatingByAnchor(document) : new Map<string, FloatingField[]>()
  const content = document?.content ?? []
  return (
    <ScaledPaper width={paper.width * PX_PER_PT}>
      <div
        className="doc-paper bg-white shadow-sm ring-1 ring-gray-200"
        style={{ width: paper.width * PX_PER_PT, padding: `${pt(24)} ${pt(layout.margins.right)} ${pt(24)} ${pt(layout.margins.left)}`, ...(paperVars(layout) as React.CSSProperties) }}
      >
        {content.map((node, index) => {
          const id = (node.attrs as { id?: string } | undefined)?.id
          const items = id ? floating.get(id) : undefined
          if (!items?.length) return <Block key={index} node={node} ctx={ctx} />
          // The last block keeps room for fields placed below it
          const last = index === content.length - 1
          const bottom = Math.max(...items.map((item) => item.y + item.h))
          return (
            <div key={index} className="relative" style={last ? { minHeight: pt(bottom) } : undefined}>
              <Block node={node} ctx={ctx} />
              {items.map((item) => (
                <FloatingInput key={item.attrs.key} item={item} ctx={ctx} fontSize={layout.fontSize} />
              ))}
            </div>
          )
        })}
      </div>
    </ScaledPaper>
  )
}

export default function DocumentForm({ schema, values, onChange, errors = {}, editable, idPrefix, controlNo = null }: Props) {
  const fields = new Map(schema.fields.map((field) => [field.key, field]))
  const ctx: Context = { values, errors, editable, fields, onChange, idPrefix, controlNo }
  const problems = Object.entries(errors).filter(([key]) => fields.has(key))
  // The page on screens wide enough for it; phones start with the list of fields
  const [view, setView] = useState<'page' | 'list'>('page')
  useEffect(() => {
    if (window.matchMedia('(max-width: 639px)').matches) setView('list')
  }, [])

  return (
    <div className="text-sm">
      <div className="mb-3 flex justify-end">
        <div className="inline-flex rounded-lg bg-gray-100 p-0.5 text-xs" role="group" aria-label="Show the form as">
          {(
            [
              ['page', 'Page', FileText],
              ['list', 'List', ListIcon],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={cn('inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium', view === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>
      {problems.length > 0 && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
          <p className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" /> {problems.length === 1 ? 'One answer needs attention' : `${problems.length} answers need attention`}
          </p>
          <ul className="mt-1 space-y-0.5 pl-6 text-xs">
            {problems.slice(0, 8).map(([key, message]) => (
              <li key={key}>
                <button
                  type="button"
                  className="text-left underline decoration-red-300 hover:decoration-red-700"
                  onClick={() => {
                    const element = document.getElementById(fieldId(ctx, key)) ?? document.getElementById(fieldId(ctx, key.replace(/_(name|date)$/, '')))
                    element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    if (element instanceof HTMLElement) element.focus({ preventScroll: true })
                  }}
                >
                  {fields.get(key)?.label}: {message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {view === 'page' ? <PageView schema={schema} ctx={ctx} /> : <FormRenderer schema={schema} values={values} onChange={onChange} errors={errors} editable={editable} idPrefix={idPrefix} />}
    </div>
  )
}
