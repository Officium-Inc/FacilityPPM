import { describe, expect, it } from 'vitest'
import {
  cleanPricingValue,
  formatCentavos,
  formatQty,
  parseAmountText,
  parsePricing,
  pricingChosen,
  pricingItemOf,
  pricingTotals,
  typedQty,
  withPricingAnswer,
  type PricingOptions,
} from '@/lib/forms/pricing'
import { validateFormData, type FormSchema } from '@/lib/forms/schema'

/** The fees of PRICING_DOCUMENT (tests/forms/fixtures.ts). */
const FEES: PricingOptions = {
  items: [
    { id: 'i1', name: 'Permit fee', description: 'Processing of the permit', price: 1500, qty: 1 },
    { id: 'i2', name: 'Security guard (per hour)', price: 250.5, qty: 2, discount: 10, editableQty: true, minQty: 1, maxQty: 12 },
    { id: 'i3', name: 'Cleaning', price: 800, qty: 1, optional: true },
  ],
  discount: true,
  tax: { label: 'VAT', rate: 12 },
}

function schemaWith(field: Record<string, unknown>): FormSchema {
  return { schemaVersion: 1, layout: 'document', page: { size: 'A4', orientation: 'portrait' }, fields: [{ key: 'fees', type: 'pricing', label: 'Fees', ...FEES, ...field } as FormSchema['fields'][number]] }
}

describe('pricing tables (D38)', () => {
  it('counts lines, discounts, tax and the total in centavos', () => {
    // Starting values: the optional item is left out
    const start = pricingTotals(FEES, undefined)
    expect(start.lines.map((line) => [line.item.id, line.qty, line.included, line.net])).toEqual([
      ['i1', 1, true, 150000],
      ['i2', 2, true, 45090],
      ['i3', 1, false, 0],
    ])
    expect(start).toMatchObject({ subtotal: 200100, discount: 5010, tax: 23411, total: 218501 })
    // The tenant's choices: more hours, the optional item ticked
    const chosen = pricingTotals(FEES, [{ item: 'i2', qty: '4', include: 'no' }, { item: 'i3', include: 'yes' }])
    expect(chosen).toMatchObject({ subtotal: 330200, discount: 10020, tax: 38422, total: 358602 })
    // Quantities outside the limits are held to them; a fixed item's quantity can't change
    expect(pricingTotals(FEES, [{ item: 'i2', qty: '99' }, { item: 'i1', qty: '5' }]).lines.map((line) => line.qty)).toEqual([1, 12, 1])
    // No tax line, no discount column: the total is the subtotal
    expect(pricingTotals({ items: FEES.items }, undefined)).toMatchObject({ subtotal: 200100, discount: 0, tax: 0, total: 200100 })
  })

  it('takes only quantities and choices from an answer, never prices', () => {
    const { value, error } = cleanPricingValue(FEES, [
      { item: 'i1', qty: '3', include: 'no', price: 1 },
      { item: 'i2', qty: '5', price: 0.01 },
      { item: 'i3', include: true },
      { item: 'i9', qty: '1' },
      'junk',
    ])
    expect(error).toBeUndefined()
    // One row per template item, in its order; the fixed item stays as set and included
    expect(value).toEqual([
      { item: 'i1', qty: '1', include: 'yes' },
      { item: 'i2', qty: '5', include: 'yes' },
      { item: 'i3', qty: '1', include: 'yes' },
    ])
    expect(pricingTotals(FEES, value).total).toBe(pricingTotals(FEES, [{ item: 'i2', qty: '5' }, { item: 'i3', include: 'yes' }]).total)
  })

  it('names the item whose quantity is wrong, and keeps its starting quantity', () => {
    expect(cleanPricingValue(FEES, [{ item: 'i2', qty: '13' }])).toMatchObject({ error: 'Security guard (per hour): enter a quantity from 1 to 12.', value: expect.arrayContaining([{ item: 'i2', qty: '2', include: 'yes' }]) })
    expect(cleanPricingValue(FEES, [{ item: 'i2', qty: 'many' }]).error).toBe('Security guard (per hour): enter a quantity.')
    expect(cleanPricingValue(FEES, [{ item: 'i2', qty: '' }]).error).toBeUndefined()
  })

  it('cleans the template settings', () => {
    const result = parsePricing({
      discount: false,
      tax: { label: '', rate: 250 },
      items: [
        { id: 'i2', name: '  Hours  ', price: -5, qty: 'x', discount: 15, optional: false, selected: true },
        { id: 'i2', name: '', price: '12.346', qty: 30, editableQty: true, minQty: 10, maxQty: 4 },
        { id: 'bad', name: 'Extra', price: 1e12, qty: 1, optional: true, selected: true },
        'junk',
      ],
    })
    expect(result).toEqual({
      options: {
        items: [
          // Defaults left out; no discount without the column; selected only with optional
          { id: 'i2', name: 'Hours', price: 0, qty: 1 },
          // A repeated id gets the next free one; min/max swapped; the quantity held to them
          { id: 'i1', name: 'Item', price: 12.35, qty: 10, editableQty: true, minQty: 4, maxQty: 10 },
          { id: 'i3', name: 'Extra', price: 100_000_000, qty: 1, optional: true, selected: true },
        ],
        tax: { label: 'VAT', rate: 100 },
      },
    })
    expect(parsePricing({ items: [] })).toEqual({ error: 'Add at least one item.' })
    expect(parsePricing({ items: Array.from({ length: 51 }, () => ({ name: 'x', price: 1, qty: 1 })) })).toMatchObject({ error: expect.stringContaining('50') })
  })

  it('reads prices, quantities and percents as typed in a cell, and makes a row with a price an item', () => {
    expect(['₱1,500.00', 'PHP 1500', '1500', ' 2 ', '10%', '0'].map(parseAmountText)).toEqual([1500, 1500, 1500, 2, 10, 0])
    expect(['', 'free', '1.2.3', '-5', '₱'].map(parseAmountText)).toEqual([undefined, undefined, undefined, undefined, undefined])
    const row = { options: { id: 'i1', editableQty: true as const, maxQty: 5 }, name: 'Hours', description: 'On site', price: '₱250.50', qty: '9', discount: '10%' }
    // The starting quantity is held within the limits; no discount without the column
    expect(pricingItemOf(row, false)).toEqual({ id: 'i1', name: 'Hours', description: 'On site', price: 250.5, qty: 5, editableQty: true, maxQty: 5 })
    expect(pricingItemOf({ ...row, qty: '' }, true)).toMatchObject({ qty: 1, discount: 10 })
    expect(pricingItemOf({ ...row, price: 'Call us' }, true)).toBeNull()
  })

  it('changes one item of an answer, keeping what was typed for the others', () => {
    const typed = [{ item: 'i2', qty: '3.' }]
    expect(withPricingAnswer(FEES, typed, 'i3', { include: 'yes' })).toEqual([
      { item: 'i1', qty: '1', include: 'yes' },
      { item: 'i2', qty: '3.', include: 'yes' },
      { item: 'i3', qty: '1', include: 'yes' },
    ])
    expect(typedQty(FEES, typed, 'i2')).toBe('3.')
    expect(typedQty(FEES, undefined, 'i2')).toBe('2')
  })

  it('formats pesos and quantities the same everywhere', () => {
    expect(formatCentavos(0)).toBe('₱0.00')
    expect(formatCentavos(5)).toBe('₱0.05')
    expect(formatCentavos(123456789)).toBe('₱1,234,567.89')
    expect(formatCentavos(-5010)).toBe('-₱50.10')
    expect(formatQty(2)).toBe('2')
    expect(formatQty(1.5)).toBe('1.5')
    expect(formatQty(0.333)).toBe('0.33')
  })

  it('validates a pricing field with the form: required means at least one item chosen', () => {
    const optionalOnly = schemaWith({ required: true, items: [{ id: 'i1', name: 'Cleaning', price: 800, qty: 1, optional: true }] })
    expect(validateFormData(optionalOnly, {}, { mode: 'submit', actor: 'tenant' }).errors).toEqual({ fees: 'Choose at least one item.' })
    const { data, errors } = validateFormData(optionalOnly, { fees: [{ item: 'i1', include: 'yes' }] }, { mode: 'submit', actor: 'tenant' })
    expect(errors).toEqual({})
    expect(data.fees).toEqual([{ item: 'i1', qty: '1', include: 'yes' }])
    expect(pricingChosen(optionalOnly.fields[0] as PricingOptions, data.fees)).toBe(true)
    // A wrong quantity is reported on the field (a draft keeps the rest)
    expect(validateFormData(schemaWith({}), { fees: [{ item: 'i2', qty: '0' }] }, { mode: 'draft', actor: 'tenant' }).errors).toEqual({ fees: 'Security guard (per hour): enter a quantity from 1 to 12.' })
  })

  it('lets only the property fill a pricing table filled in by the property', () => {
    const staff = schemaWith({ filledBy: 'staff' })
    // The tenant's answer is ignored; what staff set stays
    const base = { fees: [{ item: 'i1', qty: '1', include: 'yes' }, { item: 'i2', qty: '6', include: 'yes' }, { item: 'i3', qty: '1', include: 'no' }] }
    expect(validateFormData(staff, { fees: [{ item: 'i2', qty: '12' }] }, { mode: 'submit', actor: 'tenant', base }).data.fees).toEqual(base.fees)
    expect(validateFormData(staff, { fees: [{ item: 'i2', qty: '3' }] }, { mode: 'submit', actor: 'staff', base }).data.fees).toEqual([
      { item: 'i1', qty: '1', include: 'yes' },
      { item: 'i2', qty: '3', include: 'yes' },
      { item: 'i3', qty: '1', include: 'no' },
    ])
  })
})
