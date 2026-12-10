import { beforeAll, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import DocumentForm from '@/components/forms/document/DocumentForm'
import { parseTemplateSchema } from '@/lib/forms/document'
import { IMAGE_OK, PRICING_DOCUMENT, RICH_DOCUMENT, SAMPLE_DOCUMENT } from './fixtures'

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co'
})

function schemaOf(document: unknown = SAMPLE_DOCUMENT) {
  const result = parseTemplateSchema({ layout: 'document', page: { size: 'A4' }, document }, { normalizeImage: (src) => (src === IMAGE_OK ? src : null) })
  if ('error' in result) throw new Error(result.error)
  return result.schema
}

describe('DocumentForm (on screen, D38)', () => {
  it('lets the tenant fill only the tenant fields, in place', () => {
    const html = renderToStaticMarkup(
      createElement(DocumentForm, { schema: schemaOf(), values: { t_company_name: 'Acme' }, onChange: () => {}, editable: 'tenant', idPrefix: 't', controlNo: '0007' })
    )
    expect(html).toContain('id="t-move_date"')
    expect(html).toContain('type="date"')
    expect(html).toContain('id="t-contact"')
    expect(html).toContain('id="t-tenant_sig_name"')
    // The staff signature's printed name is not an input for the tenant
    expect(html).not.toContain('id="t-approved_name"')
    // Merge token and control number show as text; images go through the file route
    expect(html).toContain('Acme')
    expect(html).toContain('0007')
    expect(html).toContain('/api/files/receipts/form-templates/p/t/img-1.png')
  })

  it('shows the answers read-only, and lists errors with their labels', () => {
    const html = renderToStaticMarkup(
      createElement(DocumentForm, { schema: schemaOf(), values: { move_date: '2026-12-20', elevator: 'yes', slot: 'o2', contact: 'Ana Santos' }, errors: { phone: 'Enter a valid phone number.' }, editable: 'none', idPrefix: 'v' })
    )
    expect(html).not.toContain('<input id="v-move_date"')
    expect(html).toContain('20 Dec 2026')
    expect(html).toContain('Afternoon')
    expect(html).toContain('Ana Santos')
    expect(html).toContain('Phone: Enter a valid phone number.')
  })

  it('shows the page with its formatting and the free fields where they were placed', () => {
    const html = renderToStaticMarkup(createElement(DocumentForm, { schema: schemaOf(RICH_DOCUMENT), values: {}, onChange: () => {}, editable: 'tenant', idPrefix: 't' }))
    // The page uses the document's font and sizes, and offers the list view too
    expect(html).toContain('doc-paper')
    expect(html).toContain('--doc-font:&#x27;Carlito&#x27;')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('List')
    // Free fields are inputs at their place (pt from the block's top-left)
    expect(html).toMatch(/<input id="t-full_name"[^>]*style="[^"]*left:72pt;top:0pt;width:180pt;height:16pt/)
    expect(html).toContain('id="t-agree"')
    // An unsigned free signature is a box with a pen, like PandaDoc's
    expect(html).toMatch(/rounded-\[3px\] border border-green-600\/60[^>]*><button type="button" id="t-free_sig"/)
    // Text styles, raised/lowered text, merged and coloured cells, borderless table
    expect(html).toContain('<sub>2</sub>')
    expect(html).toContain('<s>old</s>')
    expect(html).toContain('font-family:&#x27;Tinos&#x27;')
    expect(html).toContain('rowspan="2"')
    expect(html).toContain('background-color:#fef9c3')
    expect(html).toContain('data-borders="none"')
  })

  it('shows a sized table and a pricing table the tenant can fill, with the totals', () => {
    const schema = schemaOf(PRICING_DOCUMENT)
    const html = renderToStaticMarkup(createElement(DocumentForm, { schema, values: { fees: [{ item: 'i2', qty: '4' }, { item: 'i3', include: 'yes' }] }, onChange: () => {}, editable: 'tenant', idPrefix: 't' }))
    // A centred table at 60% of the line, its first row 30pt high
    expect(html).toContain('<div class="doc-table" style="width:60%;margin-left:auto;margin-right:auto">')
    expect(html).toContain('<tr style="height:30pt">')
    // The pricing table is the document's table: its section row, items and prices as written
    expect(html).toContain('<div class="doc-table" id="t-fees" tabindex="-1">')
    expect(html).toContain('<td colSpan="5" style="background-color:#f3f4f6">')
    expect(html).toContain('Permits and services')
    expect(html).toContain('Processing of the permit')
    expect(html).toContain('₱1,500.00')
    // The quantity the tenant sets is an input, the optional item a checkbox; amounts are counted (not the stale one)
    expect(html).toMatch(/<input id="t-fees-i2" type="number"[^>]*value="4"/)
    expect(html).toContain('id="t-fees-i3-include"')
    expect(html).not.toContain('id="t-fees-i1"')
    expect(html).toContain('₱901.80')
    expect(html).not.toContain('₱999.00')
    // 1,500 + 4 × 250.50 less 10% + 800 = 3,201.80; VAT 12% = 384.22 → 3,586.02
    expect(html).toContain('<span>Total</span><span>₱3,586.02</span>')
  })

  it('shows a pricing table read-only to staff', () => {
    const html = renderToStaticMarkup(createElement(DocumentForm, { schema: schemaOf(PRICING_DOCUMENT), values: {}, editable: 'none', idPrefix: 'v' }))
    expect(html).not.toContain('id="v-fees-i2"')
    // The optional item is shown left out (grey, no amount)
    expect(html).toMatch(/<tr style="color:#9ca3af">.*?Cleaning/)
    // Starting quantities, optional item left out: 1,500 + 450.90 = 1,950.90; VAT 234.11 → 2,185.01
    expect(html).toContain('₱2,185.01')
  })
})
