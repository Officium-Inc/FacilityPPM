import { beforeAll, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import DocumentForm from '@/components/forms/document/DocumentForm'
import { parseTemplateSchema } from '@/lib/forms/document'
import { IMAGE_OK, SAMPLE_DOCUMENT } from './fixtures'

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://proj.supabase.co'
})

function schemaOf() {
  const result = parseTemplateSchema({ layout: 'document', page: { size: 'A4' }, document: SAMPLE_DOCUMENT }, { normalizeImage: (src) => (src === IMAGE_OK ? src : null) })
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
})
