---
name: facilityppm-document-forms
description: "How FacilityPPM's PandaDoc-style document form builder works and how to extend it safely: the Tiptap editor (components/forms/document/*), its full-screen page (app/[slug]/(editor)/forms/templates/[templateId]/document), the server whitelist and field extraction (lib/forms/document.ts), on-screen filling (DocumentForm) and the PDF (components/pdf/forms/DocumentFormPdf.tsx). Use it whenever a task touches document forms or the form template editor: adding a block, field type or field property, merge fields, signature blocks, repeating tables, images, page setup, autosave/publish, the PDF of a document form, or any 'make the form builder more like PandaDoc / Word' request, even when the user only says 'the form editor' or 'templates'."
argument-hint: "Optional feature or file, e.g. 'add a checkbox group field' or components/forms/document/nodes.tsx"
---

# FacilityPPM document forms (D38)

Custom tenant forms can be written as a document, Word / PandaDoc style: headings, formatted text (Office look-alike
fonts, sizes, colours, highlight, spacing, indent), lists, tables with merged and coloured cells (sized by dragging
their edge, corner or row lines), images resized by their corners, notice boxes, two columns and page breaks; fields
in the text, in table cells or **placed freely anywhere on the page**; signatures as a block or as a free field
(switchable), repeating tables, **pricing tables**, merge fields; a page layout with margins, default font, header and
footer. The same document is filled in on screen and printed as a PDF under the property letterhead. This
skill explains how the pieces fit, which rules keep it safe and aligned, and where a change has to land.

For Tiptap APIs themselves (extensions, node views, commands, React hooks) use the `tiptap` skill; for who may
open or change a form (permissions, files, RLS) use `facilityppm-tenant-isolation`. This skill covers our layer
on top.

## How a document form flows

```
DocumentEditor (Tiptap JSON, browser; doc.attrs = { layout, floating })
  → PATCH /api/properties/[slug]/forms/templates/[id] { draftSchema: { layout: 'document', page, serial?, document } }
  → parseTemplateSchema(…, templateDocumentOptions(template))      lib/forms/document.ts, lib/forms/server.ts
      → parseFormDocument(): whitelist + limits + keys + block ids + layout + free fields → { document, fields }
  → form_templates.draft_schema   → POST …/publish → form_template_versions.schema (a submission pins its version)
  → on screen: DocumentForm (Page view on the paper, List view = FormRenderer over `fields`)
  → PDF: FormPdf LAYOUTS.document → DocumentForm in components/pdf/forms/DocumentFormPdf.tsx
         (lib/forms/pdf-server.ts: loadFormBranding(), loadDocumentImages(); lib/forms/pdf.ts: ensureFormFonts())
```

`schema.fields` is **derived** from the document by `extractDocumentFields()` (free fields follow the fields of the
block they are pinned to). Everything downstream (`validateFormData`, `applyPrefill`, staff-only fields, review,
notifications, control numbers) reads `fields` and does not know the form is a document.

## One set of styles, in pt (why the page matches)

`lib/forms/document-style.ts` is the single source of every size: the layouts (`DEFAULT_LAYOUT`, `LEGACY_LAYOUT`,
`layoutOf()`), the `FONTS` catalog, heading sizes, list/table/notice spacing, inline field widths, free field box
sizes, letterhead measurements, `paperPt()`, and `paperVars()` (CSS variables read by the `.doc-paper` rules in
`app/globals.css`). The editor, `DocumentForm` and `DocumentFormPdf` all lay the page out from these numbers with
the **same font files** (`public/fonts/forms`, `@font-face` in the browser, `ensureFormFonts()` in react-pdf), so
text and free fields land in the same place. Never style document text with ad-hoc Tailwind sizes or px: add the
number to `document-style.ts` and use it in all three. Expect "very close", not identical (two line-breaking engines).

## The rules that keep it safe (and why)

- **The server whitelist is the control.** `parseFormDocument()` keeps only known nodes, marks and attributes,
  clamps sizes, enforces `DOCUMENT_LIMITS`, and fails on bad structure. Never store or render editor JSON that has
  not been through it, and never accept `fields` from the client. Fonts must be catalog families
  (`normalizeFontFamily()` maps Arial/Calibri/… names), colours `#rrggbb` (`normalizeColor()`), sizes in pt
  (`parseFontSize()`); marks are sorted into one order (`MARK_ORDER`) so editor and stored JSON compare equal.
- **Nothing renders as HTML.** `DocumentForm` and `DocumentFormPdf` walk the typed JSON into React / react-pdf
  elements; colours and fonts only reach a `style` after the parser validated them.
- **Keys are the stored data's identity.** `KEY_PATTERN`, unique per form across text fields, signature parts
  (`signatureKeys()`, key ≤ `SIGNATURE_KEY_MAX`), merge tokens (`t_…`, reserved) and free fields. Published keys must
  not be renamed. In the editor `UniqueFieldKeys` / `fixFieldKeys()` renumber duplicates; free fields keep theirs.
- **Block ids pin free fields.** Top-level blocks carry `attrs.id` (`BLOCK_ID_PATTERN`), kept unique by `BlockIds` /
  `fixBlockIds()` (pasted, split or duplicated blocks get a fresh one; nested blocks have none). The parser keeps
  valid unique ids and moves free fields of a missing block to the first block.
- **Free fields** (`doc.attrs.floating`): `{ anchor, x, y, w, h, kind, attrs }` in pt from the anchor block's
  top-left in the content box. They are overlays (they don't move text). The editor changes them only through
  `tr.setDocAttribute('floating', …)` (undo works); `FloatingLayer` measures blocks before zoom.
- **Layouts:** a document without `attrs.layout` prints with `LEGACY_LAYOUT` (the sizes published forms always
  used); new documents carry a full layout. Don't change `LEGACY_LAYOUT` values: old PDFs would move.
- **A pricing table is a table** (`table.attrs.pricing` = the field's settings and tax line), so every table command
  works on it (rows, columns, merge, colours, sizing). Column types (`item`, `description`, `price`, `qty`,
  `discount`, `amount`; others are text) sit on the first row's cells (`role`, each type once); every row below has
  `attrs.item` (`{ id: 'i1'…, optional, selected, editableQty, minQty, maxQty }`). A row is an item when its price
  cell holds a price (`parseAmountText()`: `₱1,500.00`, `PHP 1500`…); other rows (merged section headings, notes) have
  no amount. `pricingRows()` / `pricingItemsOf()` / `pricingFieldOf()` in `lib/forms/document.ts` read it; the
  parser clears the Amount column (amounts are counted, never stored) and needs a price column and one item.
  `PricingTables` / `fixPricingTables()` in `nodes.tsx` number new rows and write the counted amounts into the
  editor; `FormTableView` shows a badge and the totals under it. The earlier `pricingTable` block (items in its
  attributes) is turned into the same table by `upgradeDocument()` in the parser, the editor and both renderers
  (stored versions keep the old shape): keep that until no stored version has one.
- **Pricing tables never trust the browser with money.** Items, prices, fixed quantities, discounts and the tax rate
  live in the template (`FormField` type `pricing`); the answer is one row per item `{ item, qty, include }`, and
  `cleanPricingValue()` (`lib/forms/pricing.ts`) keeps only a quantity for `editableQty` items within their limits
  and `include` for `optional` ones. Totals are always recounted from the pinned version with `pricingTotals()`
  (centavos, integers) — on screen, in the PDF and in `formatFormValue()`. Pricing is document-only:
  `parseFormSchema()` (field lists) refuses the type.
- **A signature switches between block and field** (`blockToFloat()` / `floatToText()` in `DocumentEditor.tsx`)
  under the same keys: the block's printed name and date become free fields `<key>_name` (prefill `member.name`) and
  `<key>_date` (prefill `today`), and fold back when it returns to a block, so answers keep their shape. The text
  keeps the block's room as empty lines; the conversion is one transaction (one undo step).
- **Images are only the template's own uploads** (`form-templates/<property>/<template>/img-*.png`, through
  `formTemplateImageUrl()` / `templateDocumentOptions()`); browsers get file-route URLs (`mapDocumentImages()`).
- **Round trips must be stable.** The editor writes default attributes (null); the parser leaves defaults out.
  `tests/forms/document-editor.test.ts` checks every fixture survives editor JSON → parser unchanged.
- **Copy and paste keeps attributes:** field nodes put their attributes as JSON into one `data-form-*` attribute
  (`jsonAttributes()`, `jsonParse()`, `blockField()` in `nodes.tsx`).
- **Tiptap loads only in the browser, only on the editor page** (`next/dynamic`, `ssr: false`, `immediatelyRender:
  false`); import core APIs from `@tiptap/react`; every `@tiptap/*` package is pinned to one exact version.

## Adding a block, field type or format: every place it must land

1. **Styles** (`lib/forms/document-style.ts`): any size, spacing or colour it needs, used by all three renderers.
2. **Types and parser** (`lib/forms/document.ts`): the `Doc…` interface (and `DocFlowBlock` / `DocInline` / marks /
   `FloatingKind`); parse it in `flowBlock()` / `inline()` / `marksOf()` / `floatingFields()` with `common()` +
   `claim()` for keyed nodes; clamp every attribute; omit defaults.
3. **Fields** (`extractDocumentFields()` / `floatingFormField()`): map it to `FormField`s from `lib/forms/schema.ts`,
   reusing an existing `FieldType` where possible. Update `documentFromFields()` if field lists should convert to it.
4. **Editor node** (`components/forms/document/nodes.tsx`): `Node.create` / `blockField()` / a mark extension, its
   node view (drawn at its printed size), `data-form-*` round trip, `KEYED_NODES` and `TOP_LEVEL_TYPES` if needed,
   and `documentEditorExtensions()`.
5. **Editor UI:** `INSERT_ITEMS` in `DocumentEditor.tsx` (palette, drag and drop, `/` menu; `float` if it can be
   placed freely), `OUTLINE_DETAIL`, the toolbar (`DocumentToolbar.tsx`: `toolbarState()` + buttons), page setup
   (`PageSetupMenu.tsx`), `FloatingLayer.tsx` for free fields, and `FieldProperties.tsx` for its settings.
6. **On screen** (`components/forms/document/DocumentForm.tsx`): `FlowBlock` / `Inline` / `Marked` / `FloatingInput`
   for the three modes (`editable` = `tenant` | `staff` | `none`); `canEdit(ctx, field)` keeps staff fields read-only
   for tenants; reuse `FieldInput`, `TableField`, `SignatureField`; the List view needs nothing (it reads `fields`).
7. **PDF** (`components/pdf/forms/DocumentFormPdf.tsx`): `FlowBlock` / `Inline` / `runStyle()` / `Floating`, filled and
   `blank`; fonts through `pdfFontFamily()`.
8. **Tests** (`tests/forms/`): `SAMPLE_DOCUMENT` (an older-style document), `RICH_DOCUMENT` (every Word-like
   feature) and `PRICING_DOCUMENT` (sized table, pricing table, switched signature) in `fixtures.ts`; cover it in
   `document.test.ts`, `document-editor.test.ts` (round trip), `document-form.test.ts` and `document-pdf.test.ts` (a
   real PDF; font names are checked as embedded); money rules in `pricing.test.ts`.

The node, mark and attribute whitelist, limits and field mapping are in
[references/document-json.md](./references/document-json.md). Read it before changing the parser.

## Fonts

Five Office look-alikes, static TTFs under OFL in `public/fonts/forms` (sources and commits in its `README.txt`):
Arimo (Arial), Carlito (Calibri), Tinos (Times New Roman), Caladea (Cambria), Cousine (Courier New). A new font
needs all four styles as **static** TTFs (react-pdf can't use variable fonts), a `FONTS` entry, four `@font-face`
rules, and nothing else: `ensureFormFonts()` registers every catalog family. `next.config.mjs`
(`outputFileTracingIncludes`) ships the folder with the API functions that render PDFs.

## react-pdf pitfalls seen here

- A fixed-width text with `flex: 0` on top of a `flex: 1` style collapses: use `s.valueFixed` with a `width`.
- The built-in fonts (Helvetica, Times) only have WinAnsi characters: write "No." not "№"; draw ticks as SVG.
  The document fonts cover Latin with accents; Caladea has no peso sign (₱), so amounts print in `moneyFont()`
  (Tinos for Caladea documents).
- Images must be PNG or JPEG data URLs (`loadDocumentImages()` returns them).
- Hyphenation is off everywhere (`Font.registerHyphenationCallback`), like the browser.
- To look at a change, render a probe PDF and open it (the Read tool shows PDF pages).

## The editor page

`app/[slug]/(editor)/forms/templates/[templateId]/document/` (`requirePage(slug, 'forms.manage')`):
`DocumentStudioClient` owns saving (autosave PATCH about 1.2 s after a change with `x-no-progress: 1`, Ctrl/Cmd+S,
Publish and "PDF" save first, leaving asks); the PATCH route logs draft-only changes at most once per 30 minutes.
`DocumentEditor` is the workspace: outline (with free fields), toolbar + table toolbar, page setup, the page at paper
size with zoom (`editor.storage.paper.scale` for drag math), `FloatingLayer`
(free fields, block handle with move / duplicate / delete menu, page-end guides), `TableHandles` (a table's width,
position and row heights by dragging; a dashed outline previews, letting go is one undo step), palette (drag = free
field, click or `/` = in the text; dropped on a table cell = in the cell), properties (with "Place freely" / "Put in
the text", the "Signature block | Signature field" switch; while the cursor is in a pricing table, `PricingProperties`:
the column's type, the row's options, the table's settings and tax line).

## Not built (decide with the user before starting)

True pagination while typing (guides only; Tiptap's paid Pages extension), text wrapping around images, `.docx`
import/export, filling an uploaded PDF (overlay), real-time co-editing, e-signature certificates. Tiptap Pro/Cloud
extensions need a paid account and are not used.

## Verify

`pnpm typecheck`, `pnpm test` (at least `tests/forms/document*.test.ts`), `pnpm audit:tenant`, and `pnpm build`
when routes, pages or config change. Then in the browser: write a form with the change, publish, fill it in as a
tenant (Page and List views), review it as staff, and compare the PDF with the editor at 100%.
