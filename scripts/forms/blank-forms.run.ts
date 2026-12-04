/**
 * Converts the property's paper forms (`Tenant Forms/*.xlsx`) into blank PDFs (`Tenant Forms/PDF/*.pdf`) with the
 * built-in layouts (components/pdf/forms/FormPdf.tsx). The letterhead is the original text of each workbook; forms
 * generated in the app use each property's own letterhead instead. The .xlsx originals are kept.
 *
 * Run: pnpm forms:pdf   (vitest run --config vitest.forms.config.mts)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { BUILTIN_FORMS, type BuiltinFormKey } from '@/lib/forms/builtin'
import { renderFormPdfBuffer } from '@/lib/forms/pdf'

const OUTPUT = join(process.cwd(), 'Tenant Forms', 'PDF')

const CORPORATION = 'Fort 26th Condominium Corporation'

/** Letterhead and file name of each original workbook (the address lines differ slightly between forms). */
const ORIGINALS: Record<BuiltinFormKey, { file: string; addressLine: string; contactLine: string | null }> = {
  elevator_request: {
    file: 'Elevator_Request_Form.pdf',
    addressLine: '5/F Marajo, #312 26th Street West cor. 4th Avenue, Bonifacio Global City, 1634 Taguig, Metro Manila, Philippines',
    contactLine: 'Tel. No.: 856-6996 * Fax No. 856-6995',
  },
  hot_work_permit: {
    file: 'Hot_Work_Permit_Form.pdf',
    addressLine: '5/F Marajo Tower, # 312 26th Street West cor. 4th Avenue, Bonifacio Global City, 1643 Taguig, Metro Manila, Philippines',
    contactLine: 'Tel. No. 856-6996 * Fax No. 856-6995',
  },
  tools_equipment_entry: {
    file: 'Tools_and_Equipments_Entry_Form.pdf',
    addressLine: '5/F Marajo Tower, #312 26th Street West corner 4th Avenue, Bonifacio Global City, 1634, Taguig City Metro Manila, Philippines',
    contactLine: 'Tel. No.: 8856-7175 to 78   |   Fax No.: 8856-7174',
  },
  workers_access_permit: {
    file: 'Workers_Access_Permit_Form.pdf',
    addressLine: '5/F Marajo Tower, #312 26th Street, West corner Fort Avenue, Bonifacio Global City, Taguig City',
    contactLine: null,
  },
}

it('writes the blank built-in forms to Tenant Forms/PDF', async () => {
  mkdirSync(OUTPUT, { recursive: true })
  for (const [key, original] of Object.entries(ORIGINALS) as Array<[BuiltinFormKey, (typeof ORIGINALS)[BuiltinFormKey]]>) {
    const form = BUILTIN_FORMS[key]
    const buffer = await renderFormPdfBuffer({
      schema: form.schema,
      values: {},
      branding: { corporation: CORPORATION, addressLine: original.addressLine, contactLine: original.contactLine },
      logo: null,
      blank: true,
      meta: { title: form.name, controlNo: null, companyName: null, submittedAt: null, revision: 0, statusLabel: null, decidedAt: null, decidedBy: null, approved: false },
    })
    expect(buffer.subarray(0, 5).toString()).toBe('%PDF-')
    writeFileSync(join(OUTPUT, original.file), buffer)
  }
})
