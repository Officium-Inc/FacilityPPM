import { describe, expect, it } from 'vitest'
import { BUILTIN_FORMS, BUILTIN_FORM_KEYS } from '@/lib/forms/builtin'
import { renderFormPdfBuffer } from '@/lib/forms/pdf'
import { parseFormSchema } from '@/lib/forms/schema'
import { FILLED, META, SIGNATURE } from './fixtures'

const BRANDING = { corporation: 'Example Condominium Corporation', addressLine: '1 Example Street, Taguig', contactLine: 'Tel. 8123 4567' }

/** Width × height (points) of the first page. */
function mediaBox(buffer: Buffer) {
  const match = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(buffer.toString('latin1'))
  return match ? [Math.round(Number(match[1])), Math.round(Number(match[2]))] : null
}

/** Page count from the page tree. */
function pageCount(buffer: Buffer) {
  const match = /\/Count (\d+)/.exec(buffer.toString('latin1'))
  return match ? Number(match[1]) : null
}

const SIZES: Record<string, [number, number]> = {
  elevator_request: [842, 595],
  hot_work_permit: [595, 842],
  tools_equipment_entry: [842, 595],
  workers_access_permit: [612, 1008],
}

describe('form PDFs', () => {
  for (const key of BUILTIN_FORM_KEYS) {
    it(`renders ${key} blank and filled on its paper size`, async () => {
      const schema = BUILTIN_FORMS[key].schema
      const blank = await renderFormPdfBuffer({ schema, values: {}, branding: BRANDING, logo: null, meta: { ...META, title: BUILTIN_FORMS[key].name }, blank: true })
      const filled = await renderFormPdfBuffer({ schema, values: FILLED[key], branding: BRANDING, logo: null, meta: { ...META, title: BUILTIN_FORMS[key].name, approved: true, decidedBy: 'Gina Ong', decidedAt: '06 Dec 2026' } })
      for (const buffer of [blank, filled]) {
        expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
        expect(mediaBox(buffer)).toEqual(SIZES[key])
        // Like the paper forms: one page
        expect(pageCount(buffer)).toBe(1)
      }
    }, 30_000)
  }

  it('renders a custom form in the generic layout', async () => {
    const parsed = parseFormSchema({
      fields: [
        { key: 'details', type: 'section', label: 'Details' },
        { key: 'name', type: 'text', label: 'Name', required: true, width: 'half' },
        { key: 'when', type: 'date', label: 'Date', width: 'half' },
        { key: 'agree', type: 'checkbox', label: 'Agree', statement: 'I agree to the house rules.' },
        { key: 'items', type: 'table', label: 'Items', columns: [{ label: 'Item' }, { label: 'Qty', type: 'number' }], maxRows: 5 },
        { key: 'sign', type: 'signature', label: 'Signature' },
      ],
    })
    expect('schema' in parsed).toBe(true)
    if (!('schema' in parsed)) return
    const buffer = await renderFormPdfBuffer({
      schema: parsed.schema,
      values: { name: 'Ana', when: '2026-12-05', agree: true, items: [{ c1: 'Chair', c2: '2' }], sign: SIGNATURE },
      branding: BRANDING,
      logo: null,
      meta: META,
    })
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
    expect(mediaBox(buffer)).toEqual([595, 842])
  }, 30_000)
})
