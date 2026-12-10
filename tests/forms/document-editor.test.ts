import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/react'
import { EditorState } from '@tiptap/pm/state'
import { documentEditorExtensions, fixBlockIds, fixFieldKeys, fixPricingTables } from '@/components/forms/document/nodes'
import { parseFormDocument, starterDocument } from '@/lib/forms/document'
import { IMAGE_OK, PRICING_DOCUMENT, RICH_DOCUMENT, SAMPLE_DOCUMENT } from './fixtures'

/** The editor's schema, built without a browser (no node views involved). */
const schema = getSchema(documentEditorExtensions())
const allowImages = { normalizeImage: (src: string) => (src === IMAGE_OK ? src : null) }

function parsed(value: unknown) {
  const result = parseFormDocument(value, allowImages)
  if (!result.ok) throw new Error(result.error)
  return result
}

describe('document editor schema (D38)', () => {
  it('loads every document the server accepts, and gives it back unchanged', () => {
    for (const source of [SAMPLE_DOCUMENT, starterDocument('Move-in Request'), RICH_DOCUMENT, PRICING_DOCUMENT]) {
      const { document, fields } = parsed(source)
      const node = schema.nodeFromJSON(document)
      node.check()
      // Editor JSON (with its default attributes) → server parser → the same document and fields
      const again = parsed(node.toJSON())
      expect(again.document).toEqual(document)
      expect(again.fields).toEqual(fields)
    }
  })

  it('gives pasted or duplicated fields their own keys', () => {
    const doc = schema.nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'a', label: 'A' } }, { type: 'field', attrs: { key: 'a', label: 'A copy' } }] },
        { type: 'signatureBlock', attrs: { key: 'sig', label: 'S' } },
        { type: 'paragraph', content: [{ type: 'field', attrs: { key: 'sig_name', label: 'Clash with the signature' } }, { type: 'field', attrs: { key: 't_company_name', label: 'Reserved' } }, { type: 'field', attrs: { key: '', label: 'Empty' } }] },
      ],
    })
    const tr = fixFieldKeys(EditorState.create({ schema, doc }))
    expect(tr).not.toBeNull()
    const fixed = parsed(tr!.doc.toJSON())
    const keys = fixed.fields.map((field) => field.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.slice(0, 2)).toEqual(['a', 'field_1'])
  })

  it('keeps the key of a free field and renumbers a field in the text that repeats it', () => {
    const doc = schema.nodeFromJSON({
      type: 'doc',
      attrs: { floating: [{ anchor: 'b1', x: 0, y: 0, w: 50, h: 18, kind: 'text', attrs: { key: 'name', label: 'Name' } }] },
      content: [{ type: 'paragraph', attrs: { id: 'b1' }, content: [{ type: 'field', attrs: { key: 'name', label: 'Pasted' } }] }],
    })
    const tr = fixFieldKeys(EditorState.create({ schema, doc }))
    expect(tr).not.toBeNull()
    const fixed = parsed(tr!.doc.toJSON())
    expect(fixed.fields.map((field) => field.key)).toEqual(['field_1', 'name'])
  })

  it('gives every top-level block its own id and clears ids on nested blocks', () => {
    const doc = schema.nodeFromJSON({
      type: 'doc',
      content: [
        { type: 'paragraph', attrs: { id: 'bkeep' }, content: [{ type: 'text', text: 'one' }] },
        { type: 'paragraph', attrs: { id: 'bkeep' }, content: [{ type: 'text', text: 'pasted copy' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'new' }] },
        { type: 'notice', content: [{ type: 'paragraph', attrs: { id: 'bnested' }, content: [{ type: 'text', text: 'inside' }] }] },
      ],
    })
    const tr = fixBlockIds(EditorState.create({ schema, doc }))
    expect(tr).not.toBeNull()
    const ids: unknown[] = []
    tr!.doc.forEach((node) => ids.push(node.attrs.id))
    expect(ids[0]).toBe('bkeep')
    expect(new Set(ids).size).toBe(4)
    for (const id of ids) expect(id).toMatch(/^b[a-z0-9]{1,10}$/)
    expect(tr!.doc.child(3).firstChild?.attrs.id).toBeNull()
    // Already fine: nothing to do
    expect(fixBlockIds(EditorState.create({ schema, doc: tr!.doc }))).toBeNull()
  })

  it('leaves a document with good keys alone', () => {
    const doc = schema.nodeFromJSON(parsed(SAMPLE_DOCUMENT).document)
    expect(fixFieldKeys(EditorState.create({ schema, doc }))).toBeNull()
  })

  it('numbers new pricing rows and counts the Amount column as the table changes', () => {
    const json = JSON.parse(JSON.stringify(parsed(PRICING_DOCUMENT).document))
    const isPricing = (block: { type: string; attrs?: { pricing?: unknown } }) => block.type === 'table' && Boolean(block.attrs?.pricing)
    // A row added with the table toolbar: no item id yet
    const cell = (text: string) => ({ type: 'tableCell', content: [{ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) }] })
    json.content.find(isPricing).content.push({ type: 'tableRow', content: [cell('Extra'), cell('100'), cell('3'), cell(''), cell('')] })
    const state = EditorState.create({ schema, doc: schema.nodeFromJSON(json) })
    const tr = fixPricingTables(state)
    expect(tr).not.toBeNull()
    const next = state.apply(tr!)
    // Nothing more to do once fixed
    expect(fixPricingTables(next)).toBeNull()
    const table = next.doc.toJSON().content.find(isPricing)
    expect(table.content.map((row: { attrs: { item: { id: string } | null } }) => row.attrs.item?.id ?? null)).toEqual([null, 'i9', 'i1', 'i2', 'i3', 'i4'])
    // Amounts with the starting quantities (optional items too), right-aligned; the section row has none
    const amounts = table.content.slice(2).map((row: { content: Array<{ content: Array<{ attrs: { textAlign: string }; content?: Array<{ text: string }> }> }> }) => {
      const paragraph = row.content[4].content[0]
      return `${paragraph.attrs.textAlign}:${paragraph.content?.[0].text ?? ''}`
    })
    expect(amounts).toEqual(['right:₱1,500.00', 'right:₱450.90', 'right:₱800.00', 'right:₱300.00'])
    // The pricing table's key is a field key like any other
    expect(fixFieldKeys(next)).toBeNull()
  })
})
