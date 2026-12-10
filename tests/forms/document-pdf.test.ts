import { describe, expect, it } from 'vitest'
import { parseTemplateSchema } from '@/lib/forms/document'
import { renderFormPdfBuffer } from '@/lib/forms/pdf'
import { validateFormData } from '@/lib/forms/schema'
import { IMAGE_OK, META, PRICING_DOCUMENT, RICH_DOCUMENT, SAMPLE_DOCUMENT, SIGNATURE } from './fixtures'

const BRANDING = { corporation: 'Example Condominium Corporation', addressLine: '1 Example Street, Taguig', contactLine: 'Tel. 8123 4567' }

function mediaBox(buffer: Buffer) {
  const match = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(buffer.toString('latin1'))
  return match ? [Math.round(Number(match[1])), Math.round(Number(match[2]))] : null
}

function pageCount(buffer: Buffer) {
  const match = /\/Count (\d+)/.exec(buffer.toString('latin1'))
  return match ? Number(match[1]) : null
}

function schemaOf(page: Record<string, string> = { size: 'A4' }, document: unknown = SAMPLE_DOCUMENT) {
  const result = parseTemplateSchema({ layout: 'document', page, serial: { label: 'No.' }, document }, { normalizeImage: (src) => (src === IMAGE_OK ? src : null) })
  if ('error' in result) throw new Error(result.error)
  return result.schema
}

const FILLED = {
  t_company_name: 'Acme Philippines',
  move_date: '2026-12-20',
  elevator: 'yes',
  slot: 'o1',
  contact: 'Ana Santos',
  phone: '0917 123 4567',
  items: [{ c1: 'Sofa', c2: '1' }, { c1: 'Boxes', c2: '12' }],
  notes: 'Fragile items\nUse the service elevator',
  rules_ack: true,
  tenant_sig: SIGNATURE,
  tenant_sig_name: 'Ana Santos',
  tenant_sig_date: '2026-12-09',
}

describe('document form PDFs (D38)', () => {
  it('renders a filled document form across its page break', async () => {
    const schema = schemaOf()
    // Fill → validate → PDF, like a tenant submission
    const { data, errors } = validateFormData(schema, FILLED, { mode: 'submit', actor: 'tenant' })
    expect(errors).toEqual({})
    const buffer = await renderFormPdfBuffer({
      schema,
      values: data,
      branding: BRANDING,
      logo: null,
      meta: { ...META, title: 'Move-in Request', controlNo: '0001' },
      images: { [IMAGE_OK]: SIGNATURE },
    })
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
    expect(mediaBox(buffer)).toEqual([595, 842])
    expect(pageCount(buffer)).toBeGreaterThanOrEqual(2)
  }, 30_000)

  it('renders the blank form on Legal landscape without images it could not load', async () => {
    const buffer = await renderFormPdfBuffer({
      schema: schemaOf({ size: 'LEGAL', orientation: 'landscape' }),
      values: {},
      branding: BRANDING,
      logo: null,
      blank: true,
      meta: { ...META, title: 'Move-in Request' },
    })
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
    expect(mediaBox(buffer)).toEqual([1008, 612])
    expect(pageCount(buffer)).toBeGreaterThanOrEqual(2)
  }, 30_000)

  it('prints the Word-like features: fonts, header and footer, merged cells, free fields', async () => {
    const schema = schemaOf({ size: 'A4' }, RICH_DOCUMENT)
    const { data, errors } = validateFormData(schema, { full_name: 'Ana Santos', agree: true, work: 'Painting', free_sig: SIGNATURE }, { mode: 'submit', actor: 'tenant' })
    expect(errors).toEqual({})
    for (const blank of [false, true]) {
      const buffer = await renderFormPdfBuffer({
        schema,
        values: blank ? {} : data,
        branding: BRANDING,
        logo: null,
        blank,
        meta: { ...META, title: 'Fit-out Permit', controlNo: '0042' },
        images: { [IMAGE_OK]: SIGNATURE },
      })
      const text = buffer.toString('latin1')
      expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
      expect(mediaBox(buffer)).toEqual([595, 842])
      // The document's own fonts are embedded (the same files the editor shows)
      expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Carlito-Regular/)
      // The title is a heading (bold) in Tinos
      expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Tinos-Bold/)
    }
  }, 30_000)

  it('prints a sized table and a pricing table, with amounts in a font that has the peso sign', async () => {
    const schema = schemaOf({ size: 'A4' }, PRICING_DOCUMENT)
    const answers = { fees: [{ item: 'i2', qty: '4' }, { item: 'i3', include: 'yes' }], approval: SIGNATURE, approval_name: 'Ana Santos', approval_date: '2026-12-10' }
    const { data, errors } = validateFormData(schema, answers, { mode: 'submit', actor: 'tenant' })
    expect(errors).toEqual({})
    for (const blank of [false, true]) {
      const buffer = await renderFormPdfBuffer({ schema, values: blank ? {} : data, branding: BRANDING, logo: null, blank, meta: { ...META, title: 'Quotation', controlNo: '0043' } })
      const text = buffer.toString('latin1')
      expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
      expect(pageCount(buffer)).toBe(1)
      // The document is in Caladea; amounts (₱) are in Tinos, the total in bold
      expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Caladea-Regular/)
      expect(text).toMatch(/\/BaseFont \/[A-Z]{6}\+Tinos-Regular/)
    }
  }, 30_000)
})
