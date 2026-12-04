import { describe, expect, it } from 'vitest'
import { isEmptyDoc, isSafeHref, parseRichTextDoc, richTextToPlainText, RICH_TEXT_LIMITS } from '@/lib/rich-text/schema'
import { richTextToEmailHtml } from '@/lib/rich-text/email'

const ALLOWED_IMAGE = 'https://files.example.com/receipts/announcements/p/a/image.webp'
const options = { normalizeImage: (src: string) => (src === ALLOWED_IMAGE ? `${src}#stored` : null) }

function doc(...content: unknown[]) {
  return { type: 'doc', content }
}

function paragraph(...content: unknown[]) {
  return { type: 'paragraph', content }
}

function text(value: string, marks?: unknown[]) {
  return marks ? { type: 'text', text: value, marks } : { type: 'text', text: value }
}

describe('isSafeHref', () => {
  it('accepts web and mailto links', () => {
    expect(isSafeHref('https://example.com/a?b=c')).toBe(true)
    expect(isSafeHref('http://example.com')).toBe(true)
    expect(isSafeHref('mailto:pmo@example.com')).toBe(true)
  })

  it('rejects scripts, data and relative links', () => {
    expect(isSafeHref('javascript:alert(1)')).toBe(false)
    expect(isSafeHref('JAVASCRIPT:alert(1)')).toBe(false)
    expect(isSafeHref('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isSafeHref('/relative/path')).toBe(false)
    expect(isSafeHref('vbscript:x')).toBe(false)
    expect(isSafeHref(`https://example.com/${'a'.repeat(RICH_TEXT_LIMITS.hrefLength)}`)).toBe(false)
    expect(isSafeHref(42)).toBe(false)
  })
})

describe('parseRichTextDoc', () => {
  it('keeps the allowed structure and returns plain text', () => {
    const result = parseRichTextDoc(
      doc(
        { type: 'heading', attrs: { level: 2 }, content: [text('Water interruption')] },
        paragraph(text('On '), text('Saturday', [{ type: 'bold' }]), { type: 'hardBreak' }, text('8 AM to noon')),
        { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('Tower A'))] }] },
        { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph(text('Third'))] }] }
      ),
      options
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.doc.content.map((block) => block.type)).toEqual(['heading', 'paragraph', 'bulletList', 'orderedList'])
    expect(result.text).toBe('Water interruption\nOn Saturday\n8 AM to noon\n• Tower A\n3. Third')
  })

  it('drops unsafe links but keeps their text', () => {
    const result = parseRichTextDoc(doc(paragraph(text('click', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))), options)
    expect(result.ok && result.doc.content[0]).toEqual({ type: 'paragraph', content: [{ type: 'text', text: 'click' }] })
  })

  it('keeps safe links and drops unknown marks and attributes', () => {
    const result = parseRichTextDoc(
      doc(paragraph(text('site', [{ type: 'link', attrs: { href: 'https://example.com', target: '_self', onclick: 'x' } }, { type: 'textStyle', attrs: { color: 'red' } }]))),
      options
    )
    expect(result.ok && result.doc.content[0]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }],
    })
  })

  it('removes images that are not the announcement’s own uploads', () => {
    const result = parseRichTextDoc(
      doc({ type: 'image', attrs: { src: 'https://evil.example.com/x.png' } }, { type: 'image', attrs: { src: ALLOWED_IMAGE, alt: 'Map', onerror: 'x' } }),
      options
    )
    expect(result.ok && result.doc.content).toEqual([{ type: 'image', attrs: { src: `${ALLOWED_IMAGE}#stored`, alt: 'Map' } }])
    expect(result.ok && result.imageUrls).toEqual([`${ALLOWED_IMAGE}#stored`])
  })

  it('unwraps unknown blocks into paragraphs and drops empty trailing paragraphs', () => {
    const result = parseRichTextDoc(
      doc({ type: 'blockquote', content: [paragraph(text('quoted'))] }, { type: 'codeBlock', content: [text('<script>')] }, { type: 'paragraph' }),
      options
    )
    expect(result.ok && result.doc.content).toEqual([
      { type: 'paragraph', content: [{ type: 'text', text: 'quoted' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '<script>' }] },
    ])
  })

  it('rejects malformed documents and enforces limits', () => {
    expect(parseRichTextDoc(null, options).ok).toBe(false)
    expect(parseRichTextDoc({ type: 'paragraph' }, options).ok).toBe(false)
    expect(parseRichTextDoc(doc(paragraph(text('x'.repeat(RICH_TEXT_LIMITS.characters + 1)))), options).ok).toBe(false)
    const images = Array.from({ length: RICH_TEXT_LIMITS.images + 1 }, () => ({ type: 'image', attrs: { src: ALLOWED_IMAGE } }))
    expect(parseRichTextDoc(doc(...images), options).ok).toBe(false)
    let nested: unknown = paragraph(text('deep'))
    for (let i = 0; i < RICH_TEXT_LIMITS.depth + 2; i++) nested = { type: 'bulletList', content: [{ type: 'listItem', content: [nested] }] }
    expect(parseRichTextDoc(doc(nested), options).ok).toBe(false)
  })

  it('detects empty documents', () => {
    expect(isEmptyDoc({ type: 'doc', content: [] })).toBe(true)
    expect(isEmptyDoc({ type: 'doc', content: [{ type: 'paragraph' }] })).toBe(true)
    expect(isEmptyDoc({ type: 'doc', content: [{ type: 'image', attrs: { src: 'x' } }] })).toBe(false)
    expect(richTextToPlainText({ type: 'doc', content: [] })).toBe('')
  })
})

describe('richTextToEmailHtml', () => {
  it('escapes text and attributes', () => {
    const result = parseRichTextDoc(
      doc(paragraph(text('<img src=x onerror=alert(1)> & "quotes"', [{ type: 'link', attrs: { href: 'https://example.com/?a="b"&c=<d>' } }]))),
      options
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const html = richTextToEmailHtml(result.doc, 'https://app.example.com/acme/tenant/announcements/1')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quotes&quot;')
    expect(html).toContain('href="https://example.com/?a=&quot;b&quot;&amp;c=&lt;d&gt;"')
  })

  it('turns images into a link to the post', () => {
    const html = richTextToEmailHtml({ type: 'doc', content: [{ type: 'image', attrs: { src: 'x', alt: 'Floor plan' } }] }, 'https://app.example.com/post')
    expect(html).toContain('href="https://app.example.com/post"')
    expect(html).toContain('[Image: Floor plan]')
    expect(html).not.toContain('src=')
  })
})
