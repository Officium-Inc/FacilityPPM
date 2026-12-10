import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The security headers in vercel.json. Framing is allowed for the site's own pages only: the staff form page shows
 * the form's PDF in a frame (it was blank while framing was denied everywhere), other sites still can't frame it.
 */

interface HeaderRule {
  source: string
  headers: Array<{ key: string; value: string }>
}

const config = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as { headers: HeaderRule[] }

function headersFor(key: string) {
  return config.headers.flatMap((rule) => rule.headers.filter((header) => header.key.toLowerCase() === key.toLowerCase()).map((header) => ({ source: rule.source, value: header.value })))
}

describe('vercel.json security headers', () => {
  it('sets each framing header once, for every path', () => {
    expect(headersFor('X-Frame-Options')).toEqual([{ source: '/(.*)', value: 'SAMEORIGIN' }])
    const csp = headersFor('Content-Security-Policy')
    expect(csp).toHaveLength(1)
    expect(csp[0].source).toBe('/(.*)')
  })

  it('lets only the site itself frame its pages and PDFs', () => {
    const csp = headersFor('Content-Security-Policy')[0].value
    const directive = csp
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('frame-ancestors'))
    expect(directive).toBe("frame-ancestors 'self'")
  })

  it('keeps the other protections', () => {
    expect(headersFor('X-Content-Type-Options')[0]?.value).toBe('nosniff')
    expect(headersFor('Strict-Transport-Security')[0]?.value).toMatch(/max-age=\d+/)
    expect(headersFor('Content-Security-Policy')[0].value).toContain("default-src 'self'")
  })
})
