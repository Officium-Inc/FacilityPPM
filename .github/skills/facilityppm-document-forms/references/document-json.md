# Document form JSON: what the server keeps

The whitelist implemented by `parseFormDocument()` in `lib/forms/document.ts`, as of the full-screen editor
(2026-12). The code is the source of truth; update this file when you change the parser.

## Contents
- Structure
- Inline nodes
- Block nodes
- Common field attributes
- Limits
- Fields extracted from a document

## Structure

```
doc
├── flow blocks (below)
├── columns        exactly 2 `column`s, each holding flow blocks (no columns or page breaks inside)
└── pageBreak      top level only
```

Unknown block nodes become a paragraph holding their inline content; unknown inline nodes are replaced by their
content; unknown marks and attributes are dropped. Empty paragraphs at the end of the document are removed. A
document must have at least one field.

## Inline nodes

| Node | Kept attributes |
|---|---|
| `text` | `text`; marks `bold`, `italic`, `underline` only |
| `hardBreak` | none |
| `field` | common attributes + `kind` (`text`, `number`, `date`, `time`, `datetime`, `select`, `yes_no`; unknown → `text`), `size` (`short` / `long`; `medium` is the default and left out), `prefill` (a `PREFILL_BINDINGS` value; not for staff fields), `format` (`email` / `phone`, text only), `integer` / `min` / `max` (number only), `options` (select: required, non-empty, at most `SCHEMA_LIMITS.options`) |
| `token` | `binding` (a `PREFILL_BINDINGS` value; otherwise dropped). Value stored under `tokenKey(binding)` = `t_<binding with . → _>`; repeats share one key |
| `controlNo` | none (prints the form's control number) |

## Block nodes

| Node | Kept attributes / content |
|---|---|
| `paragraph` | `textAlign` (`center`, `right`, `justify`; `left` left out); inline content |
| `heading` | `level` 1–3 (anything else → 2), `textAlign` |
| `bulletList`, `orderedList` | `listItem`s of paragraphs and lists (headings become paragraphs); `start` > 1 kept (ordered, at most 10000) |
| `table` | `tableRow` → `tableCell` / `tableHeader` with `colspan` (≤ 12) and `colwidth`; `rowspan` is dropped; cells hold paragraphs and lists; short rows are padded to the widest row |
| `image` | `src` only if `normalizeImage(src)` accepts it (the template's own `img-*` upload; otherwise the image is removed), `alt` (≤ 200), `width` 10–100 % (100 left out) |
| `longText` | common attributes + `lines` 2–12 (default 3), `prefill` (not for staff fields) |
| `acknowledgement` | common attributes + `statement` (≤ `SCHEMA_LIMITS.statement`, defaults to the label) |
| `signatureBlock` | common attributes + `withName` (default true), `withDate` (true only when set), `caption` (≤ 120); key ≤ `SIGNATURE_KEY_MAX` |
| `repeatingTable` | common attributes + `columns` (1 to `SCHEMA_LIMITS.columns`; `label`, `type` `text` / `number`, `required`), `maxRows` (1 to `SCHEMA_LIMITS.rows`, default 10), `pdfRows` (1 to `maxRows`, default min(maxRows, 5)) |
| `notice` | paragraphs, headings and lists |
| `horizontalRule` | none |

## Common field attributes

`key` (`KEY_PATTERN`, not starting with `t_`, unique across the form including signature parts and tokens),
`label` (≤ `SCHEMA_LIMITS.label`, default "Untitled field"), `help` (≤ `SCHEMA_LIMITS.help`), `required` (only
`true` is kept), `requiredIf` (a `Condition`: `{ anyYes: [...] }`, `{ equals: { key, value } }` or
`{ filled: key }`; it must name other fields of the same form), `filledBy: 'staff'` (tenant is the default and
left out).

## Limits

`DOCUMENT_LIMITS`: depth 12, 6000 nodes, 60000 characters, 10 images, 150 fields, tables up to 60 rows and 12
columns, colspan 12. The stored schema is also capped at 256 KB by CHECK constraints on
`form_templates.draft_schema` and `form_template_versions.schema` (migration 031).

## Fields extracted from a document

`extractDocumentFields()` walks the document in reading order:

| Node | Field(s) |
|---|---|
| `field` | `text` (maxLength 200, `format`), `number`, `date`, `time`, `datetime`, `select` (options become `o1`, `o2`, …), `yes_no` |
| `token` | `text` with `prefill: binding`, maxLength 500 (once per binding) |
| `longText` | `textarea`, maxLength 4000, `lines` |
| `acknowledgement` | `checkbox` with `statement` |
| `signatureBlock` | `signature` under `key`; `<key>_name` `text` (prefill `member.name` unless staff) when `withName`; `<key>_date` `date` (prefill `today` unless staff) when `withDate` |
| `repeatingTable` | `table` with columns `c1`, `c2`, …, `maxRows`, `pdfRows` |
