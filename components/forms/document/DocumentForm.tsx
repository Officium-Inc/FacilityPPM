'use client'

import React from 'react'
import { AlertTriangle } from 'lucide-react'
import { FieldInput, SignatureField, TableField } from '@/components/forms/FormRenderer'
import { PREFILL_LABELS } from '@/lib/forms/builder'
import {
  signatureKeys,
  tokenKey,
  type DocAlign,
  type DocBlock,
  type DocFlowBlock,
  type DocInline,
  type DocList,
  type DocParagraph,
  type DocTextBlock,
  type FieldSize,
  type InlineFieldAttrs,
} from '@/lib/forms/document'
import { formatFormValue } from '@/lib/forms/format'
import { isRequired, type FormData, type FormField, type FormSchema, type FormValue } from '@/lib/forms/schema'
import { fileRouteUrl } from '@/lib/storage-urls'
import { cn } from '@/lib/utils'

/**
 * A document form on screen (D38): the document as written, with the answers in place. `editable` picks whose
 * fields can be filled — the tenant's (filling in), the staff's (deciding) or none (viewing); the other side's
 * fields show their values. The same document is printed by components/pdf/forms/DocumentFormPdf.tsx.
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

const SIZE_CLASS: Record<FieldSize, string> = { short: 'w-32', medium: 'w-56', long: 'w-80' }
const ALIGN_CLASS: Record<DocAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right', justify: 'text-justify' }
const INLINE_INPUT = 'inline-block max-w-full rounded-md border px-2 py-1 align-baseline text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'

/** Whether the viewer fills this field now. */
function canEdit(ctx: Context, field: FormField | undefined) {
  if (!field || !ctx.onChange || ctx.editable === 'none') return false
  return (field.filledBy === 'staff' ? 'staff' : 'tenant') === ctx.editable
}

function fieldId(ctx: Context, key: string) {
  return `${ctx.idPrefix}-${key}`
}

function ReadValue({ field, value, size = 'medium' }: { field: FormField | undefined; value: FormValue | undefined; size?: FieldSize }) {
  const text = field ? formatFormValue(field, value) : ''
  return text ? (
    <span className="whitespace-pre-line border-b border-gray-400 px-1 font-medium text-gray-900">{text}</span>
  ) : (
    <span className={cn('inline-block border-b border-gray-300 align-baseline', SIZE_CLASS[size])} aria-label={field ? `${field.label}: not filled` : undefined}>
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
          className={cn(INLINE_INPUT, border, SIZE_CLASS[attrs.size ?? 'medium'])}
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
          className={cn(INLINE_INPUT, border, 'w-28')}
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
      return (
        <input
          {...common}
          type={attrs.kind === 'datetime' ? 'datetime-local' : attrs.kind}
          className={cn(INLINE_INPUT, border)}
          value={text}
          onChange={(event) => set(event.target.value)}
        />
      )
    case 'select':
      return (
        <select {...common} className={cn(INLINE_INPUT, border, 'pr-7')} value={text} onChange={(event) => set(event.target.value)}>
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
        <span role="radiogroup" aria-label={attrs.label} className={cn('inline-flex items-center gap-3 rounded-md border px-2 py-0.5 align-baseline', border)} title={common.title}>
          {(['yes', 'no'] as const).map((choice) => (
            <label key={choice} className="inline-flex items-center gap-1 text-sm text-gray-800">
              <input type="radio" name={id} className="text-green-600 focus:ring-green-500" checked={value === choice} onChange={() => set(choice)} />
              {choice === 'yes' ? 'Yes' : 'No'}
            </label>
          ))}
        </span>
      )
  }
}

function Inline({ nodes, ctx }: { nodes: DocInline[] | undefined; ctx: Context }) {
  return (
    <>
      {(nodes ?? []).map((node, index) => {
        switch (node.type) {
          case 'text': {
            let content: React.ReactNode = node.text
            if (node.marks?.some((mark) => mark.type === 'underline')) content = <u>{content}</u>
            if (node.marks?.some((mark) => mark.type === 'italic')) content = <em>{content}</em>
            if (node.marks?.some((mark) => mark.type === 'bold')) content = <strong className="font-semibold">{content}</strong>
            return <React.Fragment key={index}>{content}</React.Fragment>
          }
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
              <span key={index} className="font-medium text-gray-900">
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
              <span key={index} className="font-semibold text-red-700">
                {ctx.controlNo ?? '—'}
              </span>
            )
        }
      })}
    </>
  )
}

function Paragraph({ node, ctx, className }: { node: DocParagraph; ctx: Context; className?: string }) {
  return (
    <p className={cn('min-h-[1.5rem] leading-8 text-gray-800', ALIGN_CLASS[node.attrs?.textAlign ?? 'left'], className)}>
      <Inline nodes={node.content} ctx={ctx} />
    </p>
  )
}

function List({ node, ctx }: { node: DocList; ctx: Context }) {
  const Tag = node.type === 'orderedList' ? 'ol' : 'ul'
  return (
    <Tag className={cn('my-2 space-y-1 pl-6', node.type === 'orderedList' ? 'list-decimal' : 'list-disc')} start={node.type === 'orderedList' ? node.attrs?.start : undefined}>
      {node.content.map((item, index) => (
        <li key={index}>
          {item.content.map((child, childIndex) => (child.type === 'paragraph' ? <Paragraph key={childIndex} node={child} ctx={ctx} /> : <List key={childIndex} node={child} ctx={ctx} />))}
        </li>
      ))}
    </Tag>
  )
}

const HEADING_CLASS = { 1: 'text-xl font-bold', 2: 'text-lg font-semibold', 3: 'text-base font-semibold' } as const

function TextBlock({ node, ctx }: { node: DocTextBlock; ctx: Context }) {
  if (node.type === 'paragraph') return <Paragraph node={node} ctx={ctx} />
  if (node.type === 'heading') {
    const Tag = `h${node.attrs.level + 1}` as 'h2' | 'h3' | 'h4'
    return (
      <Tag className={cn('mb-2 mt-4 text-gray-900 first:mt-0', HEADING_CLASS[node.attrs.level], ALIGN_CLASS[node.attrs.textAlign ?? 'left'])}>
        <Inline nodes={node.content} ctx={ctx} />
      </Tag>
    )
  }
  return <List node={node} ctx={ctx} />
}

function FieldError({ ctx, keys }: { ctx: Context; keys: string[] }) {
  const message = keys.map((key) => ctx.errors[key]).find(Boolean)
  return message ? (
    <p className="mt-1 text-xs font-medium text-red-600" role="alert">
      {message}
    </p>
  ) : null
}

function BlockLabel({ field, ctx }: { field: FormField | undefined; ctx: Context }) {
  if (!field) return null
  const required = canEdit(ctx, field) && isRequired(field, ctx.values)
  return (
    <p className="mb-1 text-sm font-medium text-gray-800">
      {field.label}
      {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      {field.filledBy === 'staff' && <span className="ml-1.5 text-xs font-normal text-gray-400">(property management)</span>}
    </p>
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
      return (
        <div className="my-3 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {node.content.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.content.map((cell, cellIndex) => {
                    const Cell = cell.type === 'tableHeader' ? 'th' : 'td'
                    return (
                      <Cell key={cellIndex} colSpan={cell.attrs?.colspan} className={cn('border border-gray-300 px-2 py-1.5 align-top', cell.type === 'tableHeader' && 'bg-gray-50 text-left font-semibold')}>
                        {cell.content.map((child, childIndex) =>
                          child.type === 'paragraph' ? <Paragraph key={childIndex} node={child} ctx={ctx} className="leading-7" /> : <List key={childIndex} node={child} ctx={ctx} />
                        )}
                      </Cell>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'image':
      return (
        <div className="my-3 flex justify-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fileRouteUrl(node.attrs.src)} alt={node.attrs.alt ?? ''} style={{ width: `${node.attrs.width ?? 100}%` }} className="h-auto max-w-full rounded" />
        </div>
      )
    case 'longText':
    case 'acknowledgement': {
      const field = ctx.fields.get(node.attrs.key)
      if (!field) return null
      const editable = canEdit(ctx, field)
      return (
        <div className="my-3">
          {node.type === 'longText' && <BlockLabel field={field} ctx={ctx} />}
          {editable || node.type === 'acknowledgement' ? (
            <FieldInput field={field} value={ctx.values[field.key]} onChange={(value) => ctx.onChange?.(field.key, value)} disabled={!editable} id={fieldId(ctx, field.key)} invalid={Boolean(ctx.errors[field.key])} />
          ) : (
            <p className="min-h-[2.25rem] whitespace-pre-line rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-800">{formatFormValue(field, ctx.values[field.key]) || <span className="text-gray-400">—</span>}</p>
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
        <div className="my-4 rounded-lg border border-gray-200 p-3">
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
          {node.attrs.caption && <p className="mt-1 text-xs text-gray-500">{node.attrs.caption}</p>}
          <FieldError ctx={ctx} keys={[keys.signature, keys.name, keys.date]} />
        </div>
      )
    }
    case 'repeatingTable': {
      const field = ctx.fields.get(node.attrs.key)
      if (!field || field.type !== 'table') return null
      return (
        <div className="my-3">
          <BlockLabel field={field} ctx={ctx} />
          <TableField field={field} value={ctx.values[field.key]} onChange={(rows) => ctx.onChange?.(field.key, rows)} disabled={!canEdit(ctx, field)} idPrefix={ctx.idPrefix} />
          <FieldError ctx={ctx} keys={[field.key]} />
        </div>
      )
    }
    case 'notice':
      return (
        <div className="my-3 rounded-r-lg border-l-4 border-gray-400 bg-gray-50 px-4 py-2 text-sm">
          {node.content.map((child, index) => (
            <TextBlock key={index} node={child} ctx={ctx} />
          ))}
        </div>
      )
    case 'horizontalRule':
      return <hr className="my-4 border-gray-300" />
  }
}

function Block({ node, ctx }: { node: DocBlock; ctx: Context }) {
  if (node.type === 'pageBreak') {
    return (
      <div className="my-6 flex items-center gap-3 text-[11px] uppercase tracking-wide text-gray-300" aria-hidden="true">
        <span className="h-px flex-1 border-t border-dashed border-gray-300" /> New page <span className="h-px flex-1 border-t border-dashed border-gray-300" />
      </div>
    )
  }
  if (node.type === 'columns') {
    return (
      <div className="grid gap-6 sm:grid-cols-2">
        {node.content.map((column, index) => (
          <div key={index} className="min-w-0">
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

export default function DocumentForm({ schema, values, onChange, errors = {}, editable, idPrefix, controlNo = null }: Props) {
  const fields = new Map(schema.fields.map((field) => [field.key, field]))
  const ctx: Context = { values, errors, editable, fields, onChange, idPrefix, controlNo }
  const problems = Object.entries(errors).filter(([key]) => fields.has(key))

  return (
    <div className="text-sm">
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
      <div className="space-y-1">
        {(schema.document?.content ?? []).map((node, index) => (
          <Block key={index} node={node} ctx={ctx} />
        ))}
      </div>
    </div>
  )
}
