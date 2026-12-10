import { beforeAll, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import DocumentForm from '@/components/forms/document/DocumentForm'
import { parseTemplateSchema } from '@/lib/forms/document'
import { IMAGE_OK, RICH_DOCUMENT, SAMPLE_DOCUMENT } from './fixtures'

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
    expect(html).toContain('Sign: Signature')
    // Text styles, raised/lowered text, merged and coloured cells, borderless table
    expect(html).toContain('<sub>2</sub>')
    expect(html).toContain('<s>old</s>')
    expect(html).toContain('font-family:&#x27;Tinos&#x27;')
    expect(html).toContain('rowspan="2"')
    expect(html).toContain('background-color:#fef9c3')
    expect(html).toContain('data-borders="none"')
  })
})
