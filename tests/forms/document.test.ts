import { describe, expect, it } from 'vitest'
import {
  documentFromFields,
  documentKeys,
  extractDocumentFields,
  nextDocumentKey,
  parseFormDocument,
  parseTemplateSchema,
  starterDocument,
  tokenKey,
  type FormDocument,
} from '@/lib/forms/document'
import { parseFormSchema, validateFormData } from '@/lib/forms/schema'
import { IMAGE_OK, SAMPLE_DOCUMENT, SIGNATURE } from './fixtures'

const allowImages = { normalizeImage: (src: string) => (src === IMAGE_OK ? src : null) }

function parse(value: unknown = SAMPLE_DOCUMENT) {
  const result = parseFormDocument(value, allowImages)
  if (!result.ok) throw new Error(result.error)
  return result
}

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

  it('evens out table rows and drops row spans', () => {
    const { document } = parse({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 2, rowspan: 3 }, content: [{ type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }] }] }] },
            { type: 'tableRow', content: [{ type: 'tableCell', content: [] }] },
          ],
        },
      ],
    })
    const table = document.content[0] as Extract<FormDocument['content'][number], { type: 'table' }>
    expect(table.content[0].content[0].attrs).toEqual({ colspan: 2 })
    expect(table.content[1].content).toHaveLength(2)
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
