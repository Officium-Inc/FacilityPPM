import { beforeAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_REPORT_SUBTITLE,
  DEFAULT_REPORT_TITLE,
  parseReportSettingsInput,
  REPORT_SECTION_KEYS,
  REPORT_TERMS_MAX,
  REPORT_TITLE_MAX,
  reportLogoPath,
  reportLogoStoragePath,
  resolveReportSettings,
  sectionVisibility,
} from '@/lib/report-settings'
import { buildFormLetterhead, sampleWorkOrderForm, SAMPLE_PHOTO_URL } from '@/lib/work-order-form-data'
import { DEFAULT_WORK_ORDER_TERMS } from '@/lib/work-order-terms'

const SUPABASE = 'https://proj.supabase.co'
const PROPERTY = '11111111-1111-4111-8111-111111111111'
const OTHER_PROPERTY = '44444444-4444-4444-8444-444444444444'
const stored = (path: string, bucket = 'receipts') => `${SUPABASE}/storage/v1/object/public/${bucket}/${path}`

beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE
})

describe('resolveReportSettings', () => {
  it('uses the defaults for missing or blank columns (databases without migration 028 included)', () => {
    const defaults = {
      logoUrl: null,
      title: DEFAULT_REPORT_TITLE,
      subtitle: DEFAULT_REPORT_SUBTITLE,
      terms: DEFAULT_WORK_ORDER_TERMS,
      sections: { photos: true, materials: true, terms: true, acknowledgment: true },
    }
    expect(resolveReportSettings(null)).toEqual(defaults)
    expect(resolveReportSettings({})).toEqual(defaults)
    expect(
      resolveReportSettings({ report_title: ' ', report_subtitle: '', work_order_terms: '  ', report_logo_url: ' ', report_hidden_sections: null })
    ).toEqual(defaults)
  })

  it('applies the saved settings', () => {
    expect(
      resolveReportSettings({
        report_logo_url: stored(`branding/${PROPERTY}/logo.png`),
        report_title: ' SERVICE REPORT ',
        report_subtitle: 'Engineering Department',
        work_order_terms: 'Our terms.',
        report_hidden_sections: ['photos', 'terms'],
      })
    ).toEqual({
      logoUrl: stored(`branding/${PROPERTY}/logo.png`),
      title: 'SERVICE REPORT',
      subtitle: 'Engineering Department',
      terms: 'Our terms.',
      sections: { photos: false, materials: true, terms: false, acknowledgment: true },
    })
  })

  it('ignores unknown section names', () => {
    expect(sectionVisibility(['approvals', 'materials', 42])).toEqual({ photos: true, materials: false, terms: true, acknowledgment: true })
  })
})

describe('parseReportSettingsInput', () => {
  it('stores blanks and the default texts as null so the property keeps following the defaults', () => {
    expect(
      parseReportSettingsInput({ title: DEFAULT_REPORT_TITLE, subtitle: '  ', terms: ` ${DEFAULT_WORK_ORDER_TERMS} `, hiddenSections: [] })
    ).toEqual({ ok: true, value: { title: null, subtitle: null, terms: null, hiddenSections: [] } })
    expect(parseReportSettingsInput({})).toEqual({ ok: true, value: { title: null, subtitle: null, terms: null, hiddenSections: [] } })
  })

  it('keeps titles on one line, keeps paragraphs in the terms and orders the sections', () => {
    expect(
      parseReportSettingsInput({
        title: '  Service\nReport  ',
        subtitle: 'Engineering   Department',
        terms: 'First paragraph.\r\n\r\nSecond paragraph.',
        hiddenSections: ['terms', 'photos', 'terms'],
      })
    ).toEqual({
      ok: true,
      value: {
        title: 'Service Report',
        subtitle: 'Engineering Department',
        terms: 'First paragraph.\n\nSecond paragraph.',
        hiddenSections: ['photos', 'terms'],
      },
    })
  })

  it('rejects text over the limits, unknown sections and wrong types', () => {
    expect(parseReportSettingsInput({ title: 'x'.repeat(REPORT_TITLE_MAX + 1) }).ok).toBe(false)
    expect(parseReportSettingsInput({ title: 'x'.repeat(REPORT_TITLE_MAX) }).ok).toBe(true)
    expect(parseReportSettingsInput({ terms: 'x'.repeat(REPORT_TERMS_MAX + 1) }).ok).toBe(false)
    expect(parseReportSettingsInput({ hiddenSections: ['approvals'] }).ok).toBe(false)
    expect(parseReportSettingsInput({ hiddenSections: 'photos' }).ok).toBe(false)
    expect(parseReportSettingsInput({ title: 5 }).ok).toBe(false)
    expect(parseReportSettingsInput(null).ok).toBe(false)
    expect(parseReportSettingsInput([]).ok).toBe(false)
  })
})

describe('report logo paths', () => {
  it('accepts only logos in the property’s own branding folder', () => {
    const path = reportLogoPath(PROPERTY, '1-a.png')
    expect(path).toBe(`branding/${PROPERTY}/1-a.png`)
    expect(reportLogoStoragePath(stored(path), PROPERTY)).toBe(path)
    expect(reportLogoStoragePath(`/api/files/receipts/${path}`, PROPERTY)).toBe(path)

    expect(reportLogoStoragePath(stored(path), OTHER_PROPERTY)).toBeNull()
    expect(reportLogoStoragePath(stored(path, 'evidence'), PROPERTY)).toBeNull()
    expect(reportLogoStoragePath(stored(`service-reports/${PROPERTY}/1-a.png`), PROPERTY)).toBeNull()
    expect(reportLogoStoragePath('https://elsewhere.example.com/logo.png', PROPERTY)).toBeNull()
    expect(reportLogoStoragePath(null, PROPERTY)).toBeNull()
  })
})

describe('sample service report', () => {
  const letterhead = buildFormLetterhead({ name: 'Riverside Tower', fax: '555-0201' }, { legal_name: 'Riverside Holdings Inc.' })

  it('shows the letterhead and settings with sample request details', () => {
    const form = sampleWorkOrderForm(letterhead, resolveReportSettings({ report_title: 'SERVICE REPORT' }))
    expect(form).toMatchObject({
      corporation: 'Riverside Holdings Inc.',
      contactLine: 'Fax 555-0201',
      title: 'SERVICE REPORT',
      serviceProvider: 'Riverside Tower',
      photos: [SAMPLE_PHOTO_URL, SAMPLE_PHOTO_URL],
      hasExcludedRows: true,
    })
    // Items provided by the tenant are listed but not charged
    expect(form.estimatedTotal).toBe(1750)
    expect(form.acknowledgments).toHaveLength(3)
  })

  it('leaves the sample photos out when the photos section is hidden', () => {
    const form = sampleWorkOrderForm(letterhead, resolveReportSettings({ report_hidden_sections: [...REPORT_SECTION_KEYS] }))
    expect(form.photos).toEqual([])
    expect(form.sections).toEqual({ photos: false, materials: false, terms: false, acknowledgment: false })
  })
})
