import { describe, expect, it } from 'vitest'
import {
  documentFromFields,
  documentKeys,
  extractDocumentFields,
  nextDocumentKey,
  parseFormDocument,
  parseTemplateSchema,
  starterDocument,
  tableColumnWidths,
  tableSlots,
  tokenKey,
  upgradeDocument,
  type FormDocument,
} from '@/lib/forms/document'
import { DEFAULT_LAYOUT, LEGACY_LAYOUT, layoutOf, normalizeColor, normalizeFontFamily, parseFontSize } from '@/lib/forms/document-style'
import { parseFormSchema, validateFormData } from '@/lib/forms/schema'
import { IMAGE_OK, PRICING_DOCUMENT, RICH_DOCUMENT, SAMPLE_DOCUMENT, SIGNATURE } from './fixtures'

const allowImages = { normalizeImage: (src: string) => (src === IMAGE_OK ? src : null) }

function parse(value: unknown = SAMPLE_DOCUMENT) {
  const result = parseFormDocument(value, allowImages)
  if (!result.ok) throw new Error(result.error)
  return result
}

const cellOf = (text: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] })

describe('parseFormDocument', () => {
  it('keeps every supported block and drops the trailing empty paragraph', () => {
    const { document } = parse()
    expect(document.content.map((block) => block.type)).toEqual([
      'heading', 'paragraph', 'paragraph', 'paragraph', 'table', 'repeatingTable', 'notice', 'pageBreak', 'columns', 'acknowledgement', 'signatureBlock', 'signatureBlock',
    ])
    expect(document.content[0]).toEqual({ type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'Move-in Request' }] })
  })

  it('extracts the fields in reading order, with signature parts and merge tokens', () => {
    const { fields } = parse()
    expect(fields.map((field) => `${field.key}:${field.type}`)).toEqual([
      't_company_name:text',
      'move_date:date',
      'elevator:yes_no',
      'slot:select',
      'contact:text',
      'phone:text',
      'items:table',
      'notes:textarea',
      'rules_ack:checkbox',
      'tenant_sig:signature',
      'tenant_sig_name:text',
      'tenant_sig_date:date',
      'approved:signature',
      'approved_name:text',
    ])
    const byKey = Object.fromEntries(fields.map((field) => [field.key, field]))
    expect(byKey.t_company_name).toMatchObject({ prefill: 'company.name' })
    expect(byKey.slot).toMatchObject({ options: [{ value: 'o1', label: 'Morning' }, { value: 'o2', label: 'Afternoon' }], requiredIf: { anyYes: ['elevator'] } })
    expect(byKey.tenant_sig_name).toMatchObject({ required: true, prefill: 'member.name' })
    expect(byKey.tenant_sig_date).toMatchObject({ required: true, prefill: 'today' })
    expect(byKey.approved_name).toMatchObject({ filledBy: 'staff' })
    expect(byKey.items).toMatchObject({ columns: [{ key: 'c1', required: true }, { key: 'c2', type: 'number' }], maxRows: 20, pdfRows: 6 })
  })

  it('drops scripts, links, unknown attributes and foreign images', () => {
    const { document } = parse({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { onclick: 'x', textAlign: 'evil' }, content: [{ type: 'text', text: 'Hi', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }, { type: 'bold' }] }] },
        { type: 'image', attrs: { src: 'https://evil.test/x.png' } },
        { type: 'image', attrs: { src: 'javascript:alert(1)' } },
        { type: 'codeBlock', content: [{ type: 'text', text: 'kept as text' }] },
        { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', kind: 'html', label: 'A', onfocus: 'x' } }] },
      ],
    })
    expect(document.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'Hi', marks: [{ type: 'bold' }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'kept as text' }] },
      { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A', kind: 'text' } }] },
    ])
  })

  it('refuses repeated or invalid keys, choices without options and dangling conditions', () => {
    const field = (attrs: Record<string, unknown>) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs }] }] })
    expect(parseFormDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }, { type: 'field', attrs: { key: 'a', label: 'B' } }] }] })).toMatchObject({ ok: false })
    expect(parseFormDocument(field({ key: 'Bad Key', label: 'A' }))).toMatchObject({ ok: false })
    expect(parseFormDocument(field({ key: 'a', kind: 'select', label: 'A', options: [] }))).toMatchObject({ ok: false })
    expect(parseFormDocument(field({ key: 'a', label: 'A', requiredIf: { filled: 'missing' } }))).toMatchObject({ ok: false })
    // A signature's printed-name key may not collide with another field
    expect(
      parseFormDocument({
        type: 'doc',
        content: [{ type: 'signatureBlock', attrs: { key: 'sig', label: 'S', withName: true } }, { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'sig_name', label: 'X' } }] }],
      })
    ).toMatchObject({ ok: false })
  })

  it('needs at least one field and respects size limits', () => {
    expect(parseFormDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'No fields' }] }] })).toEqual({ ok: false, error: 'Add at least one field to the form.' })
    const huge = { type: 'doc', content: Array.from({ length: 7000 }, () => ({ type: 'paragraph' })) }
    expect(parseFormDocument(huge)).toMatchObject({ ok: false })
  })

  it('keeps merged cells and evens out the rows around them', () => {
    const { document } = parse({
      type: 'doc',
      content: [
        {
          type: 'table',
          attrs: { borders: 'none' },
          content: [
            {
              type: 'tableRow',
              content: [{ type: 'tableCell', attrs: { colspan: 2, rowspan: 3, background: 'rgb(254, 249, 195)' }, content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }] }],
            },
            { type: 'tableRow', content: [{ type: 'tableCell', attrs: { background: 'url(evil)' }, content: [] }] },
          ],
        },
      ],
    })
    const table = document.content[0] as Extract<FormDocument['content'][number], { type: 'table' }>
    // The merged cell can't reach past the last row; its colour is kept as #rrggbb, a bad one is dropped
    expect(table.attrs).toEqual({ borders: 'none' })
    expect(table.content[0].content[0].attrs).toEqual({ colspan: 2, rowspan: 2, background: '#fef9c3' })
    expect(table.content[1].content[0].attrs).toBeUndefined()
    // Row 2's own cell sits beside the merged one: 3 columns, row 1 padded to cover them
    expect(table.content[0].content).toHaveLength(2)
    expect(table.content[1].content).toHaveLength(1)
    const slots = tableSlots(table)
    expect(slots.map((row) => row.map((slot) => `${slot.col}${slot.first ? '' : '+'}`))).toEqual([
      ['0', '2'],
      ['0+', '2'],
    ])
  })

  it('never puts columns or page breaks inside columns', () => {
    const { document } = parse({
      type: 'doc',
      content: [
        {
          type: 'columns',
          content: [
            { type: 'column', content: [{ type: 'pageBreak' }, { type: 'columns', content: [] }, { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }] },
          ],
        },
      ],
    })
    expect(document.content[0]).toEqual({
      type: 'columns',
      content: [
        { type: 'column', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A', kind: 'text' } }] }] },
        { type: 'column', content: [{ type: 'paragraph' }] },
      ],
    })
  })
})

describe('document forms and the forms engine', () => {
  it('validates a filled document form like any other', () => {
    const result = parseTemplateSchema({ layout: 'document', page: { size: 'A4' }, document: SAMPLE_DOCUMENT }, allowImages)
    if ('error' in result) throw new Error(result.error)
    const { schema } = result
    expect(schema.layout).toBe('document')
    const filled = {
      t_company_name: 'Acme',
      move_date: '2026-12-20',
      elevator: 'yes',
      slot: 'o2',
      contact: 'Ana Santos',
      phone: '0917 123 4567',
      items: [{ c1: 'Sofa', c2: '1' }],
      rules_ack: true,
      tenant_sig: SIGNATURE,
      tenant_sig_name: 'Ana Santos',
      tenant_sig_date: '2026-12-09',
      approved_name: 'Tampered',
    }
    const { data, errors } = validateFormData(schema, filled, { mode: 'submit', actor: 'tenant' })
    expect(errors).toEqual({})
    expect(data.approved_name).toBeUndefined()
    // The conditional choice is required once an elevator is needed
    expect(validateFormData(schema, { ...filled, slot: '' }, { mode: 'submit', actor: 'tenant' }).errors.slot).toBe('Required.')
  })

  it('keeps field-list forms on the generic parser', () => {
    const result = parseTemplateSchema({ fields: [{ key: 'a', type: 'text', label: 'A' }] })
    expect('schema' in result && result.schema.layout).toBe('generic')
  })

  it('starts new document forms with a valid document', () => {
    const result = parseFormDocument(starterDocument())
    expect(result.ok).toBe(true)
  })

  it('converts a field-list form to a document that keeps its keys', () => {
    const generic = parseFormSchema({
      fields: [
        { key: 'details', type: 'textarea', label: 'Details', required: true },
        { key: 'kind', type: 'select', label: 'Kind', options: [{ label: 'One' }, { label: 'Two' }] },
        { key: 'when', type: 'date', label: 'When' },
        { key: 'ok', type: 'checkbox', label: 'OK', statement: 'I agree' },
        { key: 'rows', type: 'table', label: 'Rows', columns: [{ label: 'Item' }], maxRows: 5 },
        { key: 'sign', type: 'signature', label: 'Signature', required: true },
      ],
    })
    if (!('schema' in generic)) throw new Error(generic.error)
    const converted = parseFormDocument(documentFromFields(generic.schema))
    if (!converted.ok) throw new Error(converted.error)
    expect(converted.fields.map((field) => field.key)).toEqual(['details', 'kind', 'when', 'ok', 'rows', 'sign'])
    expect(converted.fields.find((field) => field.key === 'kind')).toMatchObject({ options: [{ value: 'o1', label: 'One' }, { value: 'o2', label: 'Two' }] })
  })
})

describe('document keys', () => {
  it('lists keys with signature parts and finds free ones', () => {
    const keys = documentKeys(starterDocument())
    expect([...keys].sort()).toEqual(['field_1', 'field_2', 'field_3', 'field_3_date', 'field_3_name'])
    expect(nextDocumentKey(keys)).toBe('field_4')
    expect(tokenKey('work_order.number')).toBe('t_work_order_number')
  })

  it('extracts nothing from a document without fields', () => {
    expect(extractDocumentFields({ type: 'doc', content: [] })).toEqual([])
  })
})

describe('Word-like formatting (D38)', () => {
  it('reads fonts, sizes and colours from CSS values, and only the catalog fonts', () => {
    expect(normalizeFontFamily('"Calibri", sans-serif')).toBe('Carlito')
    expect(normalizeFontFamily("'Times New Roman', serif")).toBe('Tinos')
    expect(normalizeFontFamily('Tinos')).toBe('Tinos')
    expect(normalizeFontFamily('Comic Sans MS')).toBeNull()
    expect(parseFontSize('16px')).toBe(12)
    expect(parseFontSize('14pt')).toBe(14)
    expect(parseFontSize('200pt')).toBe(72)
    expect(parseFontSize('1em')).toBeNull()
    expect(normalizeColor('rgb(220, 38, 38)')).toBe('#dc2626')
    expect(normalizeColor('#ABC')).toBe('#aabbcc')
    expect(normalizeColor('red')).toBeNull()
    expect(normalizeColor('url(javascript:x)')).toBeNull()
  })

  it('keeps text styles and paragraph formatting, cleaned', () => {
    const { document } = parse({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { textAlign: 'left', lineHeight: 9, spaceBefore: -5, spaceAfter: 12, indent: 20 },
          content: [
            { type: 'text', text: 'A', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Calibri', fontSize: '16px', color: 'rgb(220, 38, 38)' } }] },
            { type: 'text', text: 'B', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Comic Sans', fontSize: null, color: 'red' } }] },
            { type: 'text', text: 'C', marks: [{ type: 'highlight', attrs: { color: 'url(x)' } }, { type: 'superscript' }, { type: 'subscript' }, { type: 'strike' }] },
          ],
        },
        { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] },
      ],
    })
    expect(document.content[0]).toEqual({
      type: 'paragraph',
      attrs: { lineHeight: 3, spaceBefore: 0, spaceAfter: 12, indent: 8 },
      content: [
        { type: 'text', text: 'A', marks: [{ type: 'textStyle', attrs: { fontFamily: 'Carlito', fontSize: '12pt', color: '#dc2626' } }] },
        // Nothing usable left: the style is dropped
        { type: 'text', text: 'B' },
        // A text can't be raised and lowered at once; marks come in one order
        { type: 'text', text: 'C', marks: [{ type: 'highlight' }, { type: 'strike' }, { type: 'superscript' }] },
      ],
    })
  })

  it('keeps a page layout in full, and leaves older documents on the legacy layout', () => {
    const rich = parse(RICH_DOCUMENT).document
    expect(rich.attrs?.layout).toEqual(RICH_DOCUMENT.attrs.layout)
    expect(layoutOf(parse().document)).toBe(LEGACY_LAYOUT)
    expect(parse().document.attrs).toBeUndefined()
    const odd = parse({
      type: 'doc',
      attrs: { layout: { margins: { top: 1000, left: 'x' }, font: 'Wingdings', fontSize: 2, header: { left: '', right: '  ' }, footer: { center: 'Page {page}' } } },
      content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }],
    }).document
    expect(odd.attrs?.layout).toEqual({
      margins: { top: 144, right: DEFAULT_LAYOUT.margins.right, bottom: DEFAULT_LAYOUT.margins.bottom, left: DEFAULT_LAYOUT.margins.left },
      font: 'Arimo',
      fontSize: 6,
      lineHeight: DEFAULT_LAYOUT.lineHeight,
      paragraphAfter: DEFAULT_LAYOUT.paragraphAfter,
      footer: { center: 'Page {page}' },
    })
    // New documents start with the new layout
    expect(parse(starterDocument('Test')).document.attrs?.layout).toEqual(DEFAULT_LAYOUT)
  })

  it('keeps images aligned and tables with their column proportions', () => {
    const { document } = parse(RICH_DOCUMENT)
    const image = document.content.find((block) => block.type === 'image')
    expect(image).toEqual({ type: 'image', attrs: { id: 'bimage', src: IMAGE_OK, width: 40, align: 'right' } })
    const table = document.content.find((block): block is Extract<FormDocument['content'][number], { type: 'table' }> => block.type === 'table')!
    expect(tableColumnWidths(table)).toEqual([1, 1])
  })

  it('keeps top-level block ids that are valid and not taken', () => {
    const { document } = parse({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { id: 'b1' }, content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] },
        { type: 'paragraph', attrs: { id: 'b1' }, content: [{ type: 'text', text: 'copy' }] },
        { type: 'paragraph', attrs: { id: 'bad id' }, content: [{ type: 'text', text: 'x' }] },
        { type: 'notice', attrs: { id: 'b2' }, content: [{ type: 'paragraph', attrs: { id: 'b3' }, content: [{ type: 'text', text: 'nested' }] }] },
      ],
    })
    expect(document.content.map((block) => (block.attrs as { id?: string } | undefined)?.id)).toEqual(['b1', undefined, undefined, 'b2'])
    // Ids belong to top-level blocks only
    expect((document.content[3] as Extract<FormDocument['content'][number], { type: 'notice' }>).content[0]).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'nested' }] })
  })
})

describe('sized tables and pricing tables (D38)', () => {
  type Block = FormDocument['content'][number]
  const tableOf = (attrs: Record<string, unknown>, rowAttrs?: Record<string, unknown>) =>
    parse({
      type: 'doc',
      content: [
        { type: 'table', attrs, content: [{ type: 'tableRow', ...(rowAttrs ? { attrs: rowAttrs } : {}), content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }] }] }] },
      ],
    }).document.content[0] as Extract<Block, { type: 'table' }>

  it('keeps a narrower table with its position, and row heights, cleaned', () => {
    const table = parse(PRICING_DOCUMENT).document.content.find((block): block is Extract<Block, { type: 'table' }> => block.type === 'table')!
    expect(table.attrs).toEqual({ id: 'bterms', width: 60, align: 'center' })
    expect(table.content[0].attrs).toEqual({ height: 30 })
    expect(table.content[1]).not.toHaveProperty('attrs')
    // Full width is the default (left out, with its position); limits are kept
    expect(tableOf({ width: 100, align: 'center' })).not.toHaveProperty('attrs')
    expect(tableOf({ align: 'right' })).not.toHaveProperty('attrs')
    expect(tableOf({ width: 3, align: 'middle' }).attrs).toEqual({ width: 10 })
    expect(tableOf({ width: 72.6, align: 'right' }).attrs).toEqual({ width: 73, align: 'right' })
    expect(tableOf({}, { height: 2 }).content[0].attrs).toEqual({ height: 8 })
    expect(tableOf({}, { height: 'tall' }).content[0]).not.toHaveProperty('attrs')
    expect(tableOf({}, { height: 24.3 }).content[0].attrs).toEqual({ height: 24.5 })
  })

  it('extracts a pricing table as one field, and a free signature with its printed name and date', () => {
    const { fields } = parse(PRICING_DOCUMENT)
    expect(fields.map((field) => `${field.key}:${field.type}`)).toEqual(['valid_until:date', 'fees:pricing', 'approval:signature', 'approval_name:text', 'approval_date:date'])
    const fees = fields.find((field) => field.key === 'fees')
    expect(fees).toEqual({
      key: 'fees',
      label: 'Fees',
      required: true,
      type: 'pricing',
      // Rows with a price are items (the section heading is not); typed prices, quantities and percents are read
      items: [
        { id: 'i1', name: 'Permit fee', description: 'Processing of the permit', price: 1500, qty: 1 },
        { id: 'i2', name: 'Security guard (per hour)', price: 250.5, qty: 2, discount: 10, editableQty: true, minQty: 1, maxQty: 12 },
        { id: 'i3', name: 'Cleaning', price: 800, qty: 1, optional: true },
      ],
      discount: true,
      tax: { label: 'VAT', rate: 12 },
    })
    // The parts keep the shape a signature block gives them
    expect(fields.find((field) => field.key === 'approval_name')).toMatchObject({ prefill: 'member.name', required: true })
    expect(fields.find((field) => field.key === 'approval_date')).toMatchObject({ prefill: 'today', required: true })
  })

  it('keeps a pricing table as a table: column types on the first row, row options, amounts counted not stored', () => {
    type Table = Extract<FormDocument['content'][number], { type: 'table' }>
    const table = parse(PRICING_DOCUMENT).document.content.find((block): block is Table => block.type === 'table' && Boolean(block.attrs?.pricing))!
    expect(table.attrs).toEqual({ id: 'bprice', pricing: { key: 'fees', label: 'Fees', required: true, tax: { label: 'VAT', rate: 12 } } })
    expect(table.content[0].content.map((cell) => cell.attrs?.role)).toEqual(['item', 'price', 'qty', 'discount', 'amount'])
    expect(table.content[3].attrs).toEqual({ item: { id: 'i2', editableQty: true, minQty: 1, maxQty: 12 } })
    // The merged, coloured section row stays as written
    expect(table.content[1].content[0].attrs).toEqual({ colspan: 5, background: '#f3f4f6' })
    // The typed amount is cleared (its alignment stays)
    expect(table.content[2].content[4].content).toEqual([{ type: 'paragraph', attrs: { textAlign: 'right' } }])

    const pricingTable = (rows: unknown[], pricing: Record<string, unknown> = { key: 'fees', label: 'Fees' }) => parseFormDocument({ type: 'doc', content: [{ type: 'table', attrs: { pricing }, content: rows }] })
    const header = { type: 'tableRow', content: [{ type: 'tableHeader', attrs: { role: 'item' }, content: [{ type: 'paragraph' }] }, { type: 'tableHeader', attrs: { role: 'price' }, content: [{ type: 'paragraph' }] }, { type: 'tableHeader', attrs: { role: 'price' }, content: [{ type: 'paragraph' }] }] }
    const row = (attrs: unknown, name: string, price: string) => ({ type: 'tableRow', attrs, content: [cellOf(name), cellOf(price), cellOf('')] })
    const result = pricingTable([header, row({ item: { id: 'i4' } }, 'A', '10'), row({ item: { id: 'i4' } }, 'B', 'PHP 20'), row(null, 'C', '₱30.5'), row({ item: { id: 'x', optional: 'yes', editableQty: true, minQty: 9, maxQty: 3 } }, 'D', 'free')])
    if (!result.ok) throw new Error(result.error)
    const parsed = result.document.content[0] as Table
    // A type is used once (the second unit price column is plain text); ids are unique, new rows get the next free one
    expect(parsed.content[0].content.map((cell) => cell.attrs?.role)).toEqual(['item', 'price', undefined])
    expect(parsed.content.slice(1).map((entry) => entry.attrs?.item)).toEqual([{ id: 'i4' }, { id: 'i1' }, { id: 'i2' }, { id: 'i3', editableQty: true, minQty: 3, maxQty: 9 }])
    expect(result.fields[0]).toMatchObject({ type: 'pricing', items: [{ id: 'i4', name: 'A', price: 10 }, { id: 'i1', name: 'B', price: 20 }, { id: 'i2', name: 'C', price: 30.5 }] })
    // An ordinary table keeps no pricing attributes
    const plain = parse({ type: 'doc', content: [{ type: 'table', content: [header, row({ item: { id: 'i1' } }, 'A', '10')] }, { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }] }).document.content[0] as Table
    expect(plain.content[0].content[0]).not.toHaveProperty('attrs')
    expect(plain.content[1]).not.toHaveProperty('attrs')
  })

  it('refuses a pricing table without a unit price column, without items, or with a key in use', () => {
    const header = (roles: string[]) => ({ type: 'tableRow', content: roles.map((role) => ({ type: 'tableHeader', attrs: { role }, content: [{ type: 'paragraph' }] })) })
    const item = { type: 'tableRow', content: [cellOf('Fee'), cellOf('10')] }
    const pricing = (rows: unknown[]) => parseFormDocument({ type: 'doc', content: [{ type: 'table', attrs: { pricing: { key: 'fees', label: 'Fees' } }, content: rows }] })
    expect(pricing([header(['item', 'qty']), item])).toMatchObject({ ok: false, error: expect.stringContaining('unit price') })
    expect(pricing([header(['item', 'price'])])).toMatchObject({ ok: false, error: expect.stringContaining('Fees') })
    expect(pricing([header(['item', 'price']), { type: 'tableRow', content: [cellOf('Note'), cellOf('ask us')] }])).toMatchObject({ ok: false })
    expect(pricing([header(['item', 'price']), item])).toMatchObject({ ok: true })
    const clash = parseFormDocument({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'fees', label: 'Fees' } }] },
        { type: 'table', attrs: { pricing: { key: 'fees', label: 'Fees' } }, content: [header(['item', 'price']), item] },
      ],
    })
    expect(clash).toMatchObject({ ok: false })
  })

  it('turns a pricing block saved before pricing tables were tables into the same pricing table', () => {
    const old = {
      type: 'doc',
      content: [
        {
          type: 'pricingTable',
          attrs: {
            id: 'bold',
            key: 'fees',
            label: 'Fees',
            required: true,
            discount: true,
            tax: { label: 'VAT', rate: 12 },
            items: [
              { id: 'i1', name: 'Permit fee', description: 'Processing', price: 1500, qty: 1 },
              { id: 'i2', name: 'Guard', price: 250.5, qty: 2, discount: 10, editableQty: true, minQty: 1, maxQty: 12 },
              { id: 'i3', name: 'Cleaning', price: 800, qty: 1, optional: true },
            ],
          },
        },
      ],
    }
    const upgraded = upgradeDocument(old)
    expect(upgraded.content[0]).toMatchObject({ type: 'table', attrs: { id: 'bold', pricing: { key: 'fees', label: 'Fees', required: true, tax: { label: 'VAT', rate: 12 } } } })
    // The same field (key, items with their ids, discount, tax): answers given to the old block still fit
    expect(parse(old).fields).toEqual([{ key: 'fees', label: 'Fees', required: true, type: 'pricing', items: old.content[0].attrs.items, discount: true, tax: { label: 'VAT', rate: 12 } }])
    // Documents without one are returned as they are
    expect(upgradeDocument(SAMPLE_DOCUMENT)).toBe(SAMPLE_DOCUMENT)
  })

  it('keeps pricing tables out of field-list forms', () => {
    expect(parseFormSchema({ fields: [{ key: 'fees', type: 'pricing', label: 'Fees', items: [{ id: 'i1', name: 'Fee', price: 1, qty: 1 }] }] })).toEqual({ error: 'Unknown field type.' })
  })

  it('converts a pricing field of a field list back to a pricing table', () => {
    const { fields } = parse(PRICING_DOCUMENT)
    const document = documentFromFields({ fields })
    const table = document.content.find((block) => block.type === 'table' && block.attrs?.pricing)
    expect(table).toMatchObject({ attrs: { pricing: { key: 'fees', label: 'Fees', tax: { label: 'VAT', rate: 12 } } } })
    expect(parse(document).fields.find((field) => field.key === 'fees')).toEqual(fields.find((field) => field.key === 'fees'))
  })
})

describe('free (floating) fields (D38)', () => {
  it('places free fields on their blocks and lists them after the block, top to bottom, left to right', () => {
    const { document, fields } = parse(RICH_DOCUMENT)
    expect(fields.map((field) => `${field.key}:${field.type}`)).toEqual(['full_name:text', 'agree:checkbox', 'work:text', 'free_sig:signature'])
    const byKey = Object.fromEntries(fields.map((field) => [field.key, field]))
    expect(byKey.agree).toMatchObject({ statement: 'I agree to the house rules.' })
    expect(byKey.full_name).toMatchObject({ required: true, maxLength: 200 })
    expect(byKey.full_name).not.toHaveProperty('fontSize')
    expect(document.attrs?.floating?.find((item) => item.attrs.key === 'full_name')).toEqual({
      anchor: 'bname',
      x: 72,
      y: 0,
      w: 180,
      h: 16,
      kind: 'text',
      attrs: { key: 'full_name', label: 'Full name', required: true, fontSize: 10 },
    })
    expect(documentKeys(RICH_DOCUMENT)).toEqual(new Set(['agree', 'full_name', 'free_sig', 'work']))
  })

  it('clamps boxes, pins fields of a missing block to the first block, and keeps a block a field is pinned to', () => {
    const { document } = parse({
      type: 'doc',
      attrs: {
        floating: [
          { anchor: 'gone', x: -5, y: 9999, w: 2, h: 'x', kind: 'nonsense', attrs: { key: 'a', label: 'A' } },
          { anchor: 'bend', x: 10, y: 4, w: 100, h: 18, kind: 'date', attrs: { key: 'b', label: 'B' } },
        ],
      },
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
        { type: 'paragraph', attrs: { id: 'bend' } },
      ],
    })
    // The empty last paragraph stays: a field is pinned to it
    expect(document.content).toHaveLength(2)
    const [first, second] = document.attrs?.floating ?? []
    const firstId = (document.content[0].attrs as { id?: string }).id
    expect(firstId).toMatch(/^b\w+$/)
    expect(first).toMatchObject({ anchor: firstId, x: 0, y: 4000, w: 10, h: 18, kind: 'text' })
    expect(second).toMatchObject({ anchor: 'bend', kind: 'date' })
  })

  it('refuses free fields with repeated or reserved keys and choices without options', () => {
    const withFloating = (floating: unknown[], content: unknown[] = [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }]) =>
      parseFormDocument({ type: 'doc', attrs: { floating }, content })
    expect(withFloating([{ anchor: 'x', x: 0, y: 0, w: 50, h: 18, kind: 'text', attrs: { key: 'a', label: 'Clash' } }])).toMatchObject({ ok: false })
    expect(withFloating([{ anchor: 'x', x: 0, y: 0, w: 50, h: 18, kind: 'text', attrs: { key: 't_company_name', label: 'Reserved' } }])).toMatchObject({ ok: false })
    expect(withFloating([{ anchor: 'x', x: 0, y: 0, w: 50, h: 18, kind: 'select', attrs: { key: 'b', label: 'Pick', options: [] } }])).toMatchObject({ ok: false })
    expect(withFloating([{ anchor: 'x', x: 0, y: 0, w: 50, h: 18, kind: 'text', attrs: { key: 'b', label: 'Ok' } }])).toMatchObject({ ok: true })
  })

  it('validates a document with free fields like any other form', () => {
    const { fields } = parse(RICH_DOCUMENT)
    const schema = { schemaVersion: 1 as const, layout: 'document' as const, page: { size: 'A4' as const, orientation: 'portrait' as const }, fields }
    expect(validateFormData(schema, {}, { mode: 'submit', actor: 'tenant' }).errors).toMatchObject({ full_name: expect.any(String), free_sig: expect.any(String) })
    const { errors } = validateFormData(schema, { full_name: 'Ana Santos', agree: true, work: 'Painting', free_sig: SIGNATURE }, { mode: 'submit', actor: 'tenant' })
    expect(errors).toEqual({})
  })
})
