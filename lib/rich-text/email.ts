import { escapeHtml, safeHref } from '@/lib/html'
import type { RichTextBlock, RichTextDoc, RichTextInline, RichTextList } from './schema'

/**
 * Rich text (lib/rich-text/schema.ts) as inline-styled email HTML. Every text and attribute is escaped; links
 * are re-checked. Images are private files that email clients cannot load, so they become a link to the post.
 */

const TEXT = 'margin: 0 0 12px; color: #374151; font-size: 15px; line-height: 1.6;'

function inline(content: RichTextInline[] | undefined) {
  return (content ?? [])
    .map((node) => {
      if (node.type === 'hardBreak') return '<br>'
      let html = escapeHtml(node.text)
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') html = `<strong>${html}</strong>`
        else if (mark.type === 'italic') html = `<em>${html}</em>`
        else if (mark.type === 'underline') html = `<u>${html}</u>`
        else if (mark.type === 'link' && mark.attrs?.href) html = `<a href="${safeHref(mark.attrs.href)}" style="color: #15803d;">${html}</a>`
      }
      return html
    })
    .join('')
}

function list(block: RichTextList): string {
  const tag = block.type === 'orderedList' ? 'ol' : 'ul'
  const start = block.type === 'orderedList' && block.attrs?.start ? ` start="${block.attrs.start}"` : ''
  const items = block.content
    .map((item) => `<li style="margin: 0 0 4px;">${item.content.map((child) => (child.type === 'paragraph' ? inline(child.content) : list(child))).join('')}</li>`)
    .join('')
  return `<${tag}${start} style="margin: 0 0 12px; padding-left: 24px; color: #374151; font-size: 15px; line-height: 1.6;">${items}</${tag}>`
}

function block(node: RichTextBlock, postUrl: string): string {
  switch (node.type) {
    case 'paragraph':
      return `<p style="${TEXT}">${inline(node.content) || '&nbsp;'}</p>`
    case 'heading': {
      const size = node.attrs.level === 2 ? 19 : 16
      return `<p style="margin: 20px 0 8px; color: #111827; font-size: ${size}px; font-weight: bold;">${inline(node.content)}</p>`
    }
    case 'bulletList':
    case 'orderedList':
      return list(node)
    case 'image':
      return `<p style="${TEXT}"><a href="${safeHref(postUrl)}" style="color: #15803d;">[Image: ${escapeHtml(node.attrs.alt || 'view in Tenant360')}]</a></p>`
  }
}

export function richTextToEmailHtml(doc: RichTextDoc, postUrl: string) {
  return doc.content.map((node) => block(node, postUrl)).join('')
}
