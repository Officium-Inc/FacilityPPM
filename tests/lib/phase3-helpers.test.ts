import { describe, expect, it } from 'vitest'
import { isValidCronAuthorization, MIN_CRON_SECRET_LENGTH } from '@/lib/cron'
import { cleanFileName, sniffFile } from '@/lib/file-sniff'
import { escapeHtml, escapeMultiline, safeHref } from '@/lib/html'
import { notificationRows, staffLink, tenantLink } from '@/lib/notifications'
import { isoToPhtInput, phtDate, phtInputToIso, phtStartOfDay } from '@/lib/time'

describe('cron authorization', () => {
  const secret = 's'.repeat(MIN_CRON_SECRET_LENGTH)

  it('accepts only the bearer secret', () => {
    expect(isValidCronAuthorization(`Bearer ${secret}`, secret)).toBe(true)
    expect(isValidCronAuthorization(`bearer   ${secret}`, secret)).toBe(true)
    expect(isValidCronAuthorization(`Bearer ${secret}x`, secret)).toBe(false)
    expect(isValidCronAuthorization(secret, secret)).toBe(false)
    expect(isValidCronAuthorization(null, secret)).toBe(false)
  })

  it('refuses every call when the secret is missing or short', () => {
    expect(isValidCronAuthorization('Bearer short', 'short')).toBe(false)
    expect(isValidCronAuthorization('Bearer ', '')).toBe(false)
    expect(isValidCronAuthorization('Bearer x', undefined)).toBe(false)
  })
})

describe('Philippine time inputs', () => {
  it('reads a datetime-local value as PHT', () => {
    expect(phtInputToIso('2026-12-05T09:00')).toBe('2026-12-05T01:00:00.000Z')
    expect(phtInputToIso('2026-12-05T00:30')).toBe('2026-12-04T16:30:00.000Z')
    expect(phtInputToIso('2026-02-30T09:00')).toBeNull()
    expect(phtInputToIso('2026-12-05 09:00')).toBeNull()
    expect(phtInputToIso('')).toBeNull()
  })

  it('shows an instant in PHT', () => {
    expect(isoToPhtInput('2026-12-05T01:00:00.000Z')).toBe('2026-12-05T09:00')
    expect(isoToPhtInput(null)).toBe('')
    expect(isoToPhtInput('nope')).toBe('')
  })

  it('finds the PHT day', () => {
    const lateUtc = new Date('2026-12-04T17:00:00Z') // 1 AM on Dec 5 in Manila
    expect(phtDate(lateUtc)).toBe('2026-12-05')
    expect(phtStartOfDay(lateUtc)).toBe('2026-12-04T16:00:00.000Z')
  })
})

describe('notification rows', () => {
  it('builds one row per member and key, and trims texts', () => {
    const rows = notificationRows([
      { propertyId: 'p', engineerId: 'a', type: 'announcement', title: 't'.repeat(300), message: 'm', link: '/x', dedupeKey: 'announcement:1' },
      { propertyId: 'p', engineerId: 'a', type: 'announcement', title: 'again', message: 'm', link: '/x', dedupeKey: 'announcement:1' },
      { propertyId: 'p', engineerId: 'b', type: 'announcement', title: 'b', message: 'm', link: '/x', dedupeKey: 'announcement:1' },
      { propertyId: 'p', engineerId: '', type: 'system', title: 'nobody', message: 'm', link: null },
    ])
    expect(rows).toHaveLength(2)
    expect((rows[0].title as string).length).toBe(200)
    expect(rows[1]).toMatchObject({ engineer_id: 'b', dedupe_key: 'announcement:1', read: false })
  })

  it('links into the right portal', () => {
    expect(tenantLink('acme', 'announcements/1')).toBe('/acme/tenant/announcements/1')
    expect(staffLink('acme', '/announcements/1')).toBe('/acme/announcements/1')
  })
})

describe('html escaping', () => {
  it('escapes markup and quotes', () => {
    expect(escapeHtml(`<a href="x" onclick='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;')
    expect(escapeMultiline('a\n<b>')).toBe('a<br>&lt;b&gt;')
    expect(escapeHtml(null)).toBe('')
  })

  it('keeps only web and mailto links', () => {
    expect(safeHref('https://example.com/?a="b"')).toBe('https://example.com/?a=&quot;b&quot;')
    expect(safeHref('javascript:alert(1)')).toBe('#')
    expect(safeHref('/relative')).toBe('#')
  })
})

describe('file sniffing', () => {
  const bytes = (...values: number[]) => Buffer.from(values)

  it('recognizes files by their content', () => {
    expect(sniffFile(Buffer.from('%PDF-1.7 …'), 'x.exe')).toMatchObject({ kind: 'pdf' })
    expect(sniffFile(bytes(0xff, 0xd8, 0xff, 0xe0), 'photo.pdf')).toMatchObject({ kind: 'image', mime: 'image/jpeg' })
    expect(sniffFile(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), 'a.png')).toMatchObject({ mime: 'image/png' })
    expect(sniffFile(Buffer.from('RIFF\0\0\0\0WEBPVP8 '), 'a.webp')).toMatchObject({ mime: 'image/webp' })
    expect(sniffFile(bytes(0x50, 0x4b, 0x03, 0x04, 0), 'Permit.docx')).toMatchObject({ kind: 'office', ext: 'docx' })
    expect(sniffFile(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), 'old.xls')).toMatchObject({ kind: 'office', ext: 'xls' })
  })

  it('rejects SVG, HTML and unknown or mislabeled files', () => {
    expect(sniffFile(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'), 'logo.svg')).toBeNull()
    expect(sniffFile(Buffer.from('<!doctype html><script>alert(1)</script>'), 'page.pdf')).toBeNull()
    expect(sniffFile(bytes(0x50, 0x4b, 0x03, 0x04), 'archive.zip')).toBeNull()
    expect(sniffFile(Buffer.alloc(0), 'empty.pdf')).toBeNull()
  })

  it('cleans file names', () => {
    expect(cleanFileName('../../etc/pass:wd?.pdf')).toBe('.. .. etc pass wd .pdf')
    expect(cleanFileName('   ')).toBe('file')
  })
})
