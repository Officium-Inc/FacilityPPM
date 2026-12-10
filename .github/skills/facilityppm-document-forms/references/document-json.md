# Document form JSON: what the server keeps

The whitelist implemented by `parseFormDocument()` in `lib/forms/document.ts`, as of the Word-like rework and its
second round (2026-12-10: table sizing, pricing tables). The code is the source of truth; update this file when you
change the parser.

## Contents
- Structure and document attributes
- Page layout
- Free (floating) fields
- Inline nodes and marks
- Block nodes
- Common field attributes
- Limits
- Fields extracted from a document

## Structure and document attributes

```
doc  attrs: { layout?, floating? }
├── flow blocks (below)          top-level ones may carry attrs.id (block id)
├── columns                      exactly 2 `column`s, each holding flow blocks (no columns or page breaks inside)
└── pageBreak                    top level only
```

- `attrs.layout`: the page layout (below). Absent = `LEGACY_LAYOUT` (older documents); kept in full when present.
- `attrs.floating`: free fields (below), left out when empty.
- Block ids: `BLOCK_ID_PATTERN` (`b` + 1–10 lower-case letters/digits), on top-level blocks only, unique; invalid or
  repeated ids are dropped, nested ids are never kept.

Unknown block nodes become a paragraph holding their inline content; unknown inline nodes are replaced by their
content; unknown marks and attributes are dropped. Empty paragraphs at the end are removed, except one a free field
is pinned to. A document must have at least one field.

## Page layout

`parseDocumentLayout()`: `margins` `{top, right, bottom, left}` in pt (18–144, each missing value from
`DEFAULT_LAYOUT`), `font` (a catalog family; others → Arimo), `fontSize` (6–72 pt), `lineHeight` (1–3, step 0.05),
`paragraphAfter` (0–48 pt), `header` / `footer` (`{left?, center?, right?}`, each ≤ 120 characters, empty parts
dropped, tokens `{page}` `{pages}` `{form}` `{controlNo}` filled when printing). The paper (`schema.page`) and the
control number label (`schema.serial`) stay outside the document.

## Free (floating) fields

Each `{ anchor, x, y, w, h, kind, attrs }`:

| Key | Kept |
|---|---|
| `anchor` | an existing block id; otherwise the first block (given an id if it has none) |
| `x` | 0–1200 pt from the content box's left |
| `y` | −200–4000 pt from the anchor block's top |
| `w`, `h` | 10–1200 / 10–1000 pt (defaults per kind: `FLOATING_SIZES`) |
| `kind` | `FLOATING_KINDS`: the inline kinds, `checkbox`, `signature`, `longText` (unknown → `text`) |
| `attrs` | common field attributes; the kind's options as for inline fields (prefill, format, number limits, choices — required for `select`); `statement` (checkbox); `fontSize` (6–72 pt) |

Keys share the form's key space (`claim()`): a free field's key may not repeat any other key, and `t_…` is reserved.

## Inline nodes and marks

| Node | Kept attributes |
|---|---|
| `text` | `text`; marks below |
| `hardBreak` | none |
| `field` | common attributes + `kind` (`text`, `number`, `date`, `time`, `datetime`, `select`, `yes_no`; unknown → `text`), `size` (`short` / `long`; `medium` left out), `prefill` (not for staff fields), `format` (`email` / `phone`), `integer` / `min` / `max`, `options` (select: required, at most `SCHEMA_LIMITS.options`) |
| `token` | `binding` (a `PREFILL_BINDINGS` value; otherwise dropped); value under `tokenKey(binding)` |
| `controlNo` | none |

Marks (sorted into `MARK_ORDER`): `textStyle` `{fontFamily (catalog, CSS names mapped), fontSize ('Npt', 6–72;
px converted), color (#rrggbb; rgb() converted)}` (dropped when nothing valid is left), `highlight` `{color?}`,
`bold`, `italic`, `underline`, `strike`, `superscript`, `subscript` (never both raised and lowered: subscript is
dropped).

## Block nodes

| Node | Kept attributes / content |
|---|---|
| `paragraph` | `textAlign` (`center`, `right`, `justify`), `lineHeight` (1–3), `spaceBefore` / `spaceAfter` (0–48 pt), `indent` (1–8 steps of 36 pt), `id`; inline content |
| `heading` | `level` 1–3 (else 2) + the paragraph formatting, `id` |
| `bulletList`, `orderedList` | `listItem`s of paragraphs and lists (headings become paragraphs); `start` > 1 (ordered, ≤ 10000); `id` |
| `table` | `borders: 'none'` (all borders is the default), `width` (10–99 % of the line, whole numbers; 100 left out), `align` (`center` / `right`, only with a width), `id`; `tableRow` with `height` (least height, 8–600 pt, step 0.5) → `tableCell` / `tableHeader` with `colspan` (≤ 12), `rowspan` (≤ the rows left), `colwidth`, `background` (#rrggbb); cells hold paragraphs and lists; rows are padded to the grid width counting merged cells (`tableGrid()`; renderers use `tableSlots()` and `tableColumnWidths()`) |
| `table` with `pricing` (a pricing table) | `pricing`: common attributes (the key is claimed before the cells' fields) + `tax` `{ label ≤ 20 (default VAT), rate 0–100 }`. First row's cells: `role` (`item`, `description`, `price`, `qty`, `discount`, `amount`; each once, else dropped). Rows below: `item` = `{ id }` (`i1…`, kept when valid and unique, else the next free one) + `optional` (+ `selected`), `editableQty` (+ `minQty` > 0, `maxQty`; swapped when reversed). Amount-column cells are emptied (alignment kept). Needs a `price` column and 1–50 rows with a price. Item = row whose price cell reads as a number (`parseAmountText()`); name = first line of the item cell, description = the description column or the item cell's other lines; qty empty → 1; discount kept only with a discount column. On other tables `role` and `item` are dropped |
| `image` | `src` only if `normalizeImage(src)` accepts it (else removed), `alt` (≤ 200), `width` 10–100 % (100 left out), `align` (`left` / `right`; centre left out), `id` |
| `longText` | common attributes + `lines` 2–12 (default 3), `prefill`, `id` |
| `acknowledgement` | common attributes + `statement`, `id` |
| `signatureBlock` | common attributes + `withName` (default true), `withDate` (true only when set), `caption` (≤ 120), `id`; key ≤ `SIGNATURE_KEY_MAX` |
| `repeatingTable` | common attributes + `columns` (1 to `SCHEMA_LIMITS.columns`), `maxRows`, `pdfRows`, `id` |
| `notice` | paragraphs, headings and lists; `id` |
| `horizontalRule`, `pageBreak`, `columns` | `id` |

## Common field attributes

`key` (`KEY_PATTERN`, not `t_…`, unique across the form including signature parts, tokens and free fields),
`label` (≤ `SCHEMA_LIMITS.label`, default "Untitled field"), `help`, `required` (only `true` kept), `requiredIf`
(a `Condition` naming other fields of the form), `filledBy: 'staff'` (tenant is the default and left out). Block ids
are never copied into fields.

## Limits

`DOCUMENT_LIMITS`: depth 12, 6000 nodes, 60000 characters, 10 images, 150 fields (free fields included), tables up
to 60 rows and 12 columns, colspan 12. The stored schema is also capped at 256 KB by CHECK constraints on
`form_templates.draft_schema` and `form_template_versions.schema` (migration 031).

## Fields extracted from a document

`extractDocumentFields()` walks the top-level blocks in order; after each block come the free fields pinned to it,
top to bottom, then left to right (`floatingByAnchor()`).

| Source | Field(s) |
|---|---|
| `field` (in the text or a free field of that kind) | `text` (maxLength 200, `format`), `number`, `date`, `time`, `datetime`, `select` (options `o1`, `o2`, …), `yes_no` |
| `token` | `text` with `prefill: binding`, maxLength 500 (once per binding) |
| `longText` (block or free) | `textarea`, maxLength 4000, `lines` (free: one per 16 pt of height, 2–12) |
| `acknowledgement` / free `checkbox` | `checkbox` with `statement` (free: the label when none) |
| `signatureBlock` | `signature` under `key`; `<key>_name` `text` (prefill `member.name` unless staff) when `withName`; `<key>_date` `date` (prefill `today` unless staff) when `withDate` |
| free `signature` | `signature` |
| `repeatingTable` | `table` with columns `c1`, `c2`, …, `maxRows`, `pdfRows` |
| `table` with `pricing` | `pricing` with `items` (its rows with a price, `pricingItemsOf()`), `discount` (when it has a discount column), `tax` (document forms only). The answer is one row per item `{ item, qty, include }`: `cleanPricingValue()` keeps a quantity only for `editableQty` items (within limits, else an error naming the item) and `include` only for `optional` items; prices always come from the field. Required = at least one included item with a quantity above 0 |
