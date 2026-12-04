import { describe, expect, it } from 'vitest'
import { newBuilderField, nextFieldKey, previewSchema, toBuilderFields, toBuilderPage, toSchemaInput } from '@/lib/forms/builder'
import { FIELD_TYPES, parseFormSchema } from '@/lib/forms/schema'

describe('custom form builder model', () => {
  it('builds a valid schema from one field of every type', () => {
    const fields = []
    for (const type of FIELD_TYPES) {
      const field = newBuilderField(type, fields)
      fields.push({ ...field, label: field.label || `Field ${fields.length + 1}`, statement: type === 'checkbox' ? 'I agree to the rules.' : '' })
    }
    const input = toSchemaInput(fields, { size: 'A4', orientation: 'portrait', serial: 'No.' })
    const parsed = parseFormSchema(input)
    if (!('schema' in parsed)) throw new Error(parsed.error)
    expect(parsed.schema.fields.map((field) => field.type)).toEqual([...FIELD_TYPES])
    expect(parsed.schema.serial).toEqual({ label: 'No.' })
  })

  it('round-trips a published schema through the builder unchanged', () => {
    const parsed = parseFormSchema({
      page: { size: 'LEGAL', orientation: 'landscape' },
      fields: [
        { key: 'who', type: 'text', label: 'Who', required: true, prefill: 'member.name', width: 'half', format: 'phone' },
        { key: 'when', type: 'date', label: 'When', prefill: 'today', width: 'third' },
        { key: 'kind', type: 'select', label: 'Kind', options: [{ label: 'A' }, { label: 'B' }] },
        { key: 'rows', type: 'table', label: 'Rows', maxRows: 5, columns: [{ label: 'Item', required: true }, { label: 'Qty', type: 'number' }] },
        { key: 'qty', type: 'number', label: 'Qty', integer: true, min: 1, max: 9 },
        { key: 'ok', type: 'text', label: 'Checked by', filledBy: 'staff' },
      ],
    })
    if (!('schema' in parsed)) throw new Error(parsed.error)
    const again = parseFormSchema(toSchemaInput(toBuilderFields(parsed.schema.fields), toBuilderPage(parsed.schema)))
    if (!('schema' in again)) throw new Error(again.error)
    expect(again.schema).toEqual(parsed.schema)
  })

  it('gives new fields keys that are not taken', () => {
    expect(nextFieldKey([])).toBe('field_1')
    expect(nextFieldKey([{ key: 'field_2' }, { key: 'details' }])).toBe('field_3')
    expect(nextFieldKey([{ key: 'field_1' }])).toBe('field_2')
  })

  it('drops prefills that do not fit the field type', () => {
    const field = { ...newBuilderField('date', []), label: 'Day', prefill: 'company.name' as const }
    const input = toSchemaInput([field], { size: 'A4', orientation: 'portrait', serial: '' })
    expect((input.fields[0] as Record<string, unknown>).prefill).toBeUndefined()
  })

  it('previews unfinished fields without failing', () => {
    const select = { ...newBuilderField('select', []), options: ['', 'B'] }
    const schema = previewSchema([select], { size: 'A4', orientation: 'portrait', serial: '' })
    expect(schema.fields[0]).toMatchObject({ label: 'Untitled field', options: [{ value: 'o1', label: 'Option 1' }, { value: 'o2', label: 'B' }] })
  })
})
