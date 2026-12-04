/**
 * Rich text of announcements: a strict whitelist of the Tiptap (ProseMirror) JSON the editor produces. The
 * server keeps only these nodes, marks and attributes, so stored content can be rendered without HTML
 * (components/rich-text/RichTextView.tsx) or escaped into emails (lib/rich-text/email.ts). Pure, client-safe.
 */

export type MarkType = 'bold' | 'italic' | 'underline' | 'link'

export interface RichTextMark {
  type: MarkType
  attrs?: { href: string }
}

export interface RichTextText {
  type: 'text'
  text: string
  marks?: RichTextMark[]
}

export interface RichTextHardBreak {
  type: 'hardBreak'
}

export type RichTextInline = RichTextText | RichTextHardBreak

export interface RichTextParagraph {
  type: 'paragraph'
  content?: RichTextInline[]
}

export interface RichTextHeading {
  type: 'heading'
  attrs: { level: 2 | 3 }
  content?: RichTextInline[]
}

export interface RichTextImage {
  type: 'image'
  attrs: { src: string; alt?: string }
}

export interface RichTextListItem {
  type: 'listItem'
  content: Array<RichTextParagraph | RichTextList>
}

export interface RichTextList {
  type: 'bulletList' | 'orderedList'
  attrs?: { start?: number }
  content: RichTextListItem[]
}

export type RichTextBlock = RichTextParagraph | RichTextHeading | RichTextImage | RichTextList

export interface RichTextDoc {
  type: 'doc'
  content: RichTextBlock[]
}

export const EMPTY_DOC: RichTextDoc = { type: 'doc', content: [] }

export const RICH_TEXT_LIMITS = { depth: 8, nodes: 3000, characters: 20000, images: 10, hrefLength: 2048 }

/** Links may point to web pages and email addresses only. */
export function isSafeHref(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > RICH_TEXT_LIMITS.hrefLength) return false
  if (!/^(https?:\/\/|mailto:)/i.test(value.trim())) return false
  try {
    const url = new URL(value.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:'
  } catch {
    return false
  }
}

export interface ParseOptions {
  /** Returns the stored URL for an allowed image source, or null to drop the image. */
  normalizeImage: (src: string) => string | null
}

export type ParseResult =
  | { ok: true; doc: RichTextDoc; text: string; imageUrls: string[] }
  | { ok: false; error: string }

class LimitError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Validates and cleans a document. Unknown nodes are unwrapped (their text is kept as a paragraph), unknown
 * marks and attributes are dropped, unsafe links lose their link, and images outside the announcement's own
 * uploads are removed. Fails only on malformed input or size limits.
 */
export function parseRichTextDoc(value: unknown, options: ParseOptions): ParseResult {
  if (!isObject(value) || value.type !== 'doc') return { ok: false, error: 'The text is not valid.' }

  let nodes = 0
  let characters = 0
  const imageUrls: string[] = []

  const count = () => {
    nodes += 1
    if (nodes > RICH_TEXT_LIMITS.nodes) throw new LimitError('The text is too long.')
  }

  function marksOf(raw: unknown): RichTextMark[] | undefined {
    if (!Array.isArray(raw)) return undefined
    const marks: RichTextMark[] = []
    for (const mark of raw) {
      if (!isObject(mark)) continue
      if (mark.type === 'bold' || mark.type === 'italic' || mark.type === 'underline') {
        if (!marks.some((existing) => existing.type === mark.type)) marks.push({ type: mark.type })
      } else if (mark.type === 'link') {
        const href = isObject(mark.attrs) ? mark.attrs.href : undefined
        if (isSafeHref(href) && !marks.some((existing) => existing.type === 'link')) marks.push({ type: 'link', attrs: { href: href.trim() } })
      }
    }
    return marks.length ? marks : undefined
  }

  /** Inline content of a paragraph or heading; nested blocks are flattened to their text. */
  function inline(raw: unknown, depth: number): RichTextInline[] {
    if (depth > RICH_TEXT_LIMITS.depth) throw new LimitError('The text is nested too deeply.')
    if (!Array.isArray(raw)) return []
    const out: RichTextInline[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
      if (node.type === 'text') {
        if (typeof node.text !== 'string' || !node.text) continue
        characters += node.text.length
        if (characters > RICH_TEXT_LIMITS.characters) throw new LimitError('The text is too long.')
        const marks = marksOf(node.marks)
        out.push(marks ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text })
      } else if (node.type === 'hardBreak') {
        out.push({ type: 'hardBreak' })
      } else {
        out.push(...inline(node.content, depth + 1))
      }
    }
    return out
  }

  function listItem(raw: unknown, depth: number): RichTextListItem | null {
    if (!isObject(raw)) return null
    count()
    const content: Array<RichTextParagraph | RichTextList> = []
    for (const child of blocks(raw.content, depth + 1)) {
      if (child.type === 'paragraph' || child.type === 'bulletList' || child.type === 'orderedList') content.push(child)
      else if (child.type === 'heading') content.push({ type: 'paragraph', ...(child.content ? { content: child.content } : {}) })
    }
    return { type: 'listItem', content: content.length ? content : [{ type: 'paragraph' }] }
  }

  function blocks(raw: unknown, depth: number): RichTextBlock[] {
    if (depth > RICH_TEXT_LIMITS.depth) throw new LimitError('The text is nested too deeply.')
    if (!Array.isArray(raw)) return []
    const out: RichTextBlock[] = []
    for (const node of raw) {
      if (!isObject(node)) continue
      count()
      switch (node.type) {
        case 'paragraph': {
          const content = inline(node.content, depth + 1)
          out.push(content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
          break
        }
        case 'heading': {
          const level = isObject(node.attrs) && node.attrs.level === 3 ? 3 : 2
          const content = inline(node.content, depth + 1)
          out.push(content.length ? { type: 'heading', attrs: { level }, content } : { type: 'heading', attrs: { level } })
          break
        }
        case 'bulletList':
        case 'orderedList': {
          const items = Array.isArray(node.content)
            ? node.content.map((item) => listItem(item, depth + 1)).filter((item): item is RichTextListItem => item !== null)
            : []
          if (!items.length) break
          const start = isObject(node.attrs) && Number.isInteger(node.attrs.start) && (node.attrs.start as number) > 1
            ? Math.min(node.attrs.start as number, 10000)
            : undefined
          out.push(node.type === 'orderedList' && start ? { type: 'orderedList', attrs: { start }, content: items } : { type: node.type, content: items })
          break
        }
        case 'image': {
          const src = isObject(node.attrs) && typeof node.attrs.src === 'string' ? options.normalizeImage(node.attrs.src) : null
          if (!src) break
          if (imageUrls.length >= RICH_TEXT_LIMITS.images) throw new LimitError(`Add at most ${RICH_TEXT_LIMITS.images} images.`)
          imageUrls.push(src)
          const alt = isObject(node.attrs) && typeof node.attrs.alt === 'string' ? node.attrs.alt.slice(0, 200) : ''
          out.push(alt ? { type: 'image', attrs: { src, alt } } : { type: 'image', attrs: { src } })
          break
        }
        default: {
          // Unknown blocks (quotes, code, tables…) keep their text as a paragraph
          const content = inline(node.content, depth + 1)
          if (content.length) out.push({ type: 'paragraph', content })
        }
      }
    }
    return out
  }

  try {
    const content = blocks(value.content, 1)
    // Drop empty paragraphs at the end (the editor always leaves one)
    while (content.length && content[content.length - 1].type === 'paragraph' && !(content[content.length - 1] as RichTextParagraph).content) {
      content.pop()
    }
    const doc: RichTextDoc = { type: 'doc', content }
    return { ok: true, doc, text: richTextToPlainText(doc), imageUrls }
  } catch (error) {
    if (error instanceof LimitError) return { ok: false, error: error.message }
    throw error
  }
}

function inlineText(content: RichTextInline[] | undefined) {
  return (content ?? []).map((node) => (node.type === 'text' ? node.text : '\n')).join('')
}

function listText(list: RichTextList, indent: string): string[] {
  return list.content.flatMap((item, index) => {
    const bullet = list.type === 'orderedList' ? `${(list.attrs?.start ?? 1) + index}.` : '•'
    return item.content.flatMap((child, childIndex) =>
      child.type === 'paragraph'
        ? [`${indent}${childIndex === 0 ? `${bullet} ` : '  '}${inlineText(child.content)}`]
        : listText(child, `${indent}  `)
    )
  })
}

/** Plain text of a document (search, previews, the email's text part). */
export function richTextToPlainText(doc: RichTextDoc): string {
  return doc.content
    .flatMap((block) => {
      switch (block.type) {
        case 'paragraph':
        case 'heading':
          return [inlineText(block.content)]
        case 'bulletList':
        case 'orderedList':
          return listText(block, '')
        case 'image':
          return []
      }
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Whether a document has any text or image. */
export function isEmptyDoc(doc: RichTextDoc) {
  return !doc.content.some((block) => block.type === 'image') && !richTextToPlainText(doc).trim()
}
