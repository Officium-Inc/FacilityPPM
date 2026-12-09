import React from 'react'
import { Image, Page, Text, View } from '@react-pdf/renderer'
import {
  tokenKey,
  signatureKeys,
  type DocAlign,
  type DocBlock,
  type DocFlowBlock,
  type DocInline,
  type DocList,
  type DocParagraph,
  type DocTable,
  type DocTextBlock,
  type FieldSize,
} from '@/lib/forms/document'
import { formatFormDate, formatFormValue } from '@/lib/forms/format'
import type { FormData, FormField } from '@/lib/forms/schema'
import { CheckBox, Footer, LINE, Letterhead, Ruled, TitleRow, s, type FormPdfProps } from './primitives'

/**
 * Document forms as PDFs (D38): the form's document laid out as written — headings, text with the answers in place
 * (underlined), tables, repeating tables, notices, two columns, signature blocks — under the property letterhead
 * (the document has its own title; the control number is printed top right when the form has one).
 * Blank forms print lines to fill by hand. Page breaks fall where the author put them, and where a page is full.
 */

const BLANKS: Record<FieldSize, string> = { short: '_'.repeat(12), medium: '_'.repeat(22), long: '_'.repeat(38) }
const HEADING_SIZES = { 1: 15, 2: 12.5, 3: 10.5 } as const
const BASE = { fontSize: 9.5, lineHeight: 1.45 }

type Marks = Array<{ type: 'bold' | 'italic' | 'underline' }> | undefined

function fontOf(marks: Marks, bold = false) {
  const isBold = bold || Boolean(marks?.some((mark) => mark.type === 'bold'))
  const isItalic = Boolean(marks?.some((mark) => mark.type === 'italic'))
  return isBold && isItalic ? 'Helvetica-BoldOblique' : isBold ? 'Helvetica-Bold' : isItalic ? 'Helvetica-Oblique' : 'Helvetica'
}

interface Context {
  values: FormData
  blank: boolean
  fields: Map<string, FormField>
  controlNo: string | null
  images: Record<string, string>
}

/** The answer of a field as text, or a blank line when it has none (or on a blank form). */
function answer(ctx: Context, key: string, size: FieldSize = 'medium') {
  const field = ctx.fields.get(key)
  const value = ctx.blank || !field ? '' : formatFormValue(field, ctx.values[key])
  return value || BLANKS[size]
}

function Inline({ nodes, ctx, bold = false }: { nodes: DocInline[] | undefined; ctx: Context; bold?: boolean }) {
  return (
    <>
      {(nodes ?? []).map((node, index) => {
        switch (node.type) {
          case 'text':
            return (
              <Text key={index} style={{ fontFamily: fontOf(node.marks, bold), ...(node.marks?.some((mark) => mark.type === 'underline') ? { textDecoration: 'underline' } : {}) }}>
                {node.text}
              </Text>
            )
          case 'hardBreak':
            return <Text key={index}>{'\n'}</Text>
          case 'field': {
            const filled = !ctx.blank && Boolean(ctx.fields.get(node.attrs.key) && formatFormValue(ctx.fields.get(node.attrs.key) as FormField, ctx.values[node.attrs.key]))
            return (
              <Text key={index} style={filled ? { textDecoration: 'underline', fontFamily: 'Helvetica' } : { fontFamily: 'Helvetica' }}>
                {` ${answer(ctx, node.attrs.key, node.attrs.size)} `}
              </Text>
            )
          }
          case 'token':
            return (
              <Text key={index} style={{ fontFamily: fontOf(undefined, bold) }}>
                {answer(ctx, tokenKey(node.attrs.binding))}
              </Text>
            )
          case 'controlNo':
            return (
              <Text key={index} style={{ fontFamily: 'Helvetica-Bold', color: '#a61c1c' }}>
                {ctx.blank || !ctx.controlNo ? BLANKS.short : ctx.controlNo}
              </Text>
            )
        }
      })}
    </>
  )
}

const ALIGN: Record<DocAlign, 'left' | 'center' | 'right' | 'justify'> = { left: 'left', center: 'center', right: 'right', justify: 'justify' }

function Paragraph({ node, ctx, compact = false }: { node: DocParagraph; ctx: Context; compact?: boolean }) {
  return (
    <Text style={{ ...BASE, marginBottom: compact ? 2 : 6, textAlign: ALIGN[node.attrs?.textAlign ?? 'left'] }}>
      {node.content?.length ? <Inline nodes={node.content} ctx={ctx} /> : ' '}
    </Text>
  )
}

function List({ node, ctx, depth = 0 }: { node: DocList; ctx: Context; depth?: number }) {
  const start = node.type === 'orderedList' ? node.attrs?.start ?? 1 : 1
  return (
    <View style={{ marginBottom: depth ? 0 : 6, paddingLeft: depth ? 12 : 4 }}>
      {node.content.map((item, index) => (
        <View key={index} style={{ flexDirection: 'row', marginBottom: 2 }} wrap={false}>
          <Text style={{ ...BASE, width: 16 }}>{node.type === 'orderedList' ? `${start + index}.` : '•'}</Text>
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

function TextBlock({ node, ctx }: { node: DocTextBlock; ctx: Context }) {
  if (node.type === 'paragraph') return <Paragraph node={node} ctx={ctx} />
  if (node.type === 'heading') {
    return (
      <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: HEADING_SIZES[node.attrs.level], marginTop: node.attrs.level === 1 ? 2 : 6, marginBottom: 5, textAlign: ALIGN[node.attrs.textAlign ?? 'left'] }} minPresenceAhead={30}>
        {node.content?.length ? <Inline nodes={node.content} ctx={ctx} bold /> : ' '}
      </Text>
    )
  }
  return <List node={node} ctx={ctx} />
}

/** Column widths of a table: from the editor's column widths when given, else equal. */
function columnWidths(table: DocTable) {
  const first = table.content[0]
  const widths: number[] = []
  for (const cell of first.content) {
    const span = cell.attrs?.colspan ?? 1
    const given = cell.attrs?.colwidth ?? []
    for (let i = 0; i < span; i++) widths.push(given[i] ?? 0)
  }
  const known = widths.filter((width) => width > 0)
  const fallback = known.length ? known.reduce((sum, width) => sum + width, 0) / known.length : 1
  return widths.map((width) => (width > 0 ? width : fallback))
}

function Table({ node, ctx }: { node: DocTable; ctx: Context }) {
  const widths = columnWidths(node)
  return (
    <View style={{ borderWidth: 0.75, borderColor: LINE, marginBottom: 8 }}>
      {node.content.map((row, rowIndex) => {
        let column = 0
        return (
          <View key={rowIndex} style={{ flexDirection: 'row', ...(rowIndex ? { borderTopWidth: 0.75, borderColor: LINE } : {}) }} wrap={false}>
            {row.content.map((cell, cellIndex) => {
              const span = cell.attrs?.colspan ?? 1
              const flex = widths.slice(column, column + span).reduce((sum, width) => sum + width, 0)
              column += span
              const header = cell.type === 'tableHeader'
              return (
                <View
                  key={cellIndex}
                  style={{ flex, padding: 4, minHeight: 18, ...(cellIndex < row.content.length - 1 ? { borderRightWidth: 0.75, borderColor: LINE } : {}), ...(header ? { backgroundColor: '#f3f4f6' } : {}) }}
                >
                  {cell.content.map((child, childIndex) =>
                    child.type === 'paragraph' ? (
                      <Text key={childIndex} style={{ fontSize: 9, lineHeight: 1.35, textAlign: ALIGN[child.attrs?.textAlign ?? 'left'] }}>
                        {child.content?.length ? <Inline nodes={child.content} ctx={ctx} bold={header} /> : ' '}
                      </Text>
                    ) : (
                      <List key={childIndex} node={child} ctx={ctx} depth={1} />
                    )
                  )}
                </View>
              )
            })}
          </View>
        )
      })}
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
        <View style={{ marginBottom: 8, alignItems: 'center' }} wrap={false}>
          <Image src={data} style={{ width: `${node.attrs.width ?? 100}%`, objectFit: 'contain' }} />
        </View>
      )
    }
    case 'longText': {
      const value = ctx.blank ? '' : typeof ctx.values[node.attrs.key] === 'string' ? (ctx.values[node.attrs.key] as string) : ''
      return (
        <View style={{ marginBottom: 8 }} wrap={false}>
          <Text style={s.boxLabel}>{node.attrs.label}</Text>
          <Ruled value={value} lines={node.attrs.lines ?? 3} />
        </View>
      )
    }
    case 'acknowledgement':
      return (
        <View style={{ flexDirection: 'row', marginBottom: 8 }} wrap={false}>
          <CheckBox checked={!ctx.blank && ctx.values[node.attrs.key] === true} />
          <Text style={{ ...BASE, flex: 1 }}>{node.attrs.statement}</Text>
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
        <View style={{ marginBottom: 8 }}>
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
    case 'notice':
      return (
        <View style={{ backgroundColor: '#f3f4f6', borderLeftWidth: 3, borderLeftColor: '#9ca3af', paddingVertical: 6, paddingHorizontal: 8, marginBottom: 8 }} wrap={false}>
          {node.content.map((child, index) => (
            <TextBlock key={index} node={child} ctx={ctx} />
          ))}
        </View>
      )
    case 'horizontalRule':
      return <View style={{ borderBottomWidth: 0.75, borderBottomColor: '#9ca3af', marginVertical: 6 }} />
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

/** A document form on its page(s), with the letterhead, the title and the control number. */
export function DocumentForm({ schema, values, branding, logo, meta, blank = false, images = {} }: FormPdfProps) {
  const ctx: Context = {
    values,
    blank,
    fields: new Map(schema.fields.map((field) => [field.key, field])),
    controlNo: meta.controlNo,
    images,
  }
  return (
    <Page size={schema.page.size} orientation={schema.page.orientation} style={s.page}>
      <Letterhead branding={branding} logo={logo} />
      {/* The document carries its own title; only the control number is added, on the right */}
      {schema.serial ? <TitleRow title="" serialLabel={schema.serial.label} serial={blank ? null : meta.controlNo} /> : <View style={{ height: 8 }} />}
      {(schema.document?.content ?? []).map((node, index) => (
        <Block key={index} node={node} ctx={ctx} />
      ))}
      <Footer meta={meta} blank={blank} />
    </Page>
  )
}
