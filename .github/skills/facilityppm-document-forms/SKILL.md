---
name: facilityppm-document-forms
description: "How FacilityPPM's PandaDoc-style document form builder works and how to extend it safely: the Tiptap editor (components/forms/document/*), its full-screen page (app/[slug]/(editor)/forms/templates/[templateId]/document), the server whitelist and field extraction (lib/forms/document.ts), on-screen filling (DocumentForm) and the PDF (components/pdf/forms/DocumentFormPdf.tsx). Use it whenever a task touches document forms or the form template editor: adding a block, field type or field property, merge fields, signature blocks, repeating tables, images, page setup, autosave/publish, the PDF of a document form, or any 'make the form builder more like PandaDoc / Word' request, even when the user only says 'the form editor' or 'templates'."
argument-hint: "Optional feature or file, e.g. 'add a checkbox group field' or components/forms/document/nodes.tsx"
---

# FacilityPPM document forms (D38)

Custom tenant forms can be written as a document: headings, text, lists, tables, images, notice boxes, two
columns and page breaks, with fillable fields placed in the text and in tables, plus signature blocks, repeating
tables and merge fields. The same document is filled in on screen and printed as a PDF under the property
letterhead. This skill explains how the pieces fit, which rules keep it safe, and where a change has to land.

For Tiptap APIs themselves (extensions, node views, commands, React hooks) use the `tiptap` skill; for who may
open or change a form (permissions, files, RLS) use `facilityppm-tenant-isolation`. This skill covers our layer
on top.

## How a document form flows

```
DocumentEditor (Tiptap JSON, browser)
  → PATCH /api/properties/[slug]/forms/templates/[id] { draftSchema: { layout: 'document', page, serial?, document } }
  → parseTemplateSchema(…, templateDocumentOptions(template))      lib/forms/document.ts, lib/forms/server.ts
      → parseFormDocument(): whitelist + limits + keys → { document, fields }
  → form_templates.draft_schema   → POST …/publish → form_template_versions.schema (a submission pins its version)
  → on screen: DocumentForm (components/forms/document/DocumentForm.tsx), in TenantFormClient / FormSubmissionClient
  → PDF: FormPdf LAYOUTS.document → DocumentForm in components/pdf/forms/DocumentFormPdf.tsx
         (lib/forms/pdf-server.ts: loadFormBranding(), loadDocumentImages() as data URLs)
```

`schema.fields` is **derived** from the document by `extractDocumentFields()`. Everything downstream
(`validateFormData`, `applyPrefill`, staff-only fields, review, notifications, control numbers) reads `fields`
and does not know the form is a document. That is the design's main lever: a new block only has to produce
ordinary `FormField`s to get validation, prefill and storage for free.

## The rules that keep it safe (and why)

- **The server whitelist is the control.** The browser's JSON is untrusted. `parseFormDocument()` keeps only
  known nodes, marks and attributes, clamps sizes, enforces `DOCUMENT_LIMITS`, and fails on bad structure.
  Never store or render editor JSON that has not been through it, and never accept `fields` from the client.
- **Nothing renders as HTML.** `DocumentForm` and `DocumentFormPdf` walk the typed JSON into React / react-pdf
  elements. Don't add `dangerouslySetInnerHTML` or let a URL attribute through without the parser's checks.
- **Keys are the stored data's identity.** `KEY_PATTERN` (`^[a-z][a-z0-9_]{0,39}$`), unique per form;
  `t_…` is reserved for merge fields (`tokenKey('company.name')` → `t_company_name`); a signature block also
  claims `<key>_name` / `<key>_date` (`signatureKeys()`, key at most `SIGNATURE_KEY_MAX` = 34). Published keys
  must not be renamed, because submitted answers are stored under them. In the editor, `UniqueFieldKeys` /
  `fixFieldKeys()` renumber duplicates from paste or undo; a new keyed node must join `KEYED_NODES` to get this.
- **Images are only the template's own uploads**: `form-templates/<property>/<template>/img-*.png` in the
  private `receipts` bucket. The parser keeps an image only if `templateDocumentOptions(template).normalizeImage`
  (`formTemplateImageUrl()`) accepts it; pages convert stored URLs with `mapDocumentImages(doc, fileRouteUrl)`
  before they reach a browser; the PDF embeds them via `loadDocumentImages()`. Uploads go through
  `…/templates/[id]/images` (`toFormImagePng()`).
- **Round trips must be stable.** The editor writes default attributes; the parser leaves defaults out
  (e.g. field size `medium`, image width 100, paragraph align `left`) so a saved document parses back
  identically (`tests/forms/document-editor.test.ts` checks this). Keep that property for new attributes.
- **Copy and paste keeps attributes.** Field nodes put all attributes as JSON into one `data-form-*` attribute
  in `renderHTML` and read it back in `parseHTML` (`jsonAttributes()`, `jsonParse()`, `blockField()` in
  `nodes.tsx`). Follow the same pattern, or pasted fields lose their settings.
- **Tiptap loads only in the browser, only where needed.** Import core APIs from `@tiptap/react` (it re-exports
  `@tiptap/core`, which is not a direct dependency). The editor is a `next/dynamic` import with `ssr: false` on
  the editor page; `useEditor` uses `immediatelyRender: false`. Shared pieces that must stay light (paper sizes,
  letterhead) live in `components/forms/document/PaperPage.tsx`, which has no Tiptap import.
- **Screen and PDF are "the same form", not pixel-identical.** The browser and react-pdf break lines
  differently; pages break at explicit page breaks plus PDF overflow. Don't promise live pagination.

## Adding a block or field type: every place it must land

Work through this list in order; skipping one usually shows up as a field that saves but never prints, or
prints but cannot be filled in.

1. **Types and parser** (`lib/forms/document.ts`): add the `Doc…` interface and include it in `DocFlowBlock` /
   `DocInline`; parse it in `flowBlock()` (blocks) or `inline()` (inline) using `common()` + `claim()` for
   keyed nodes; clamp every attribute; omit defaults.
2. **Fields** (`extractDocumentFields()` in the same file): map the node to one or more `FormField`s from
   `lib/forms/schema.ts`. Reuse an existing `FieldType` if at all possible, since validation, prefill and the
   field-list layouts already handle it. Also update `documentFromFields()` if a field-list form should convert to
   the new node.
3. **Editor node** (`components/forms/document/nodes.tsx`): `Node.create` or `blockField(name, defaults, View)`,
   a node view with `ReactNodeViewRenderer`, `data-form-*` HTML round trip; add keyed nodes to `KEYED_NODES`; add
   the extension to `documentEditorExtensions()`.
4. **Editor UI** (`components/forms/document/DocumentEditor.tsx`): an `INSERT_ITEMS` entry (palette, drag and
   drop and the `/` menu all read it), `OUTLINE_DETAIL` for the left outline, and `SELECTABLE` if it is not keyed.
   Properties: `FieldProperties.tsx` (label, key, required, required-if, filled by, plus the node's own options).
5. **On screen** (`components/forms/document/DocumentForm.tsx`): render it in `FlowBlock` / `Inline` for the three
   modes (`editable` = `tenant` | `staff` | `none`); use `canEdit(ctx, field)` so staff-only fields stay
   read-only for tenants; reuse `FieldInput`, `TableField`, `SignatureField` from `FormRenderer.tsx`.
6. **PDF** (`components/pdf/forms/DocumentFormPdf.tsx`): render it in `FlowBlock` / `Inline`, both filled and
   `blank` (lines to write on). Use the shared styles in `components/pdf/forms/primitives.tsx`.
7. **Styles**: editor-only CSS goes under `.doc-editor` in `app/globals.css`.
8. **Tests and fixtures** (`tests/forms/`): add the node to `SAMPLE_DOCUMENT` in `fixtures.ts`, then cover it in
   `document.test.ts` (whitelist, limits, extracted fields), `document-editor.test.ts` (editor schema round
   trip; it uses `getSchema(documentEditorExtensions())`, no browser), `document-form.test.ts` (on-screen render)
   and `document-pdf.test.ts` (renders a real PDF).

The node and attribute whitelist, limits and field mapping as they stand today are in
[references/document-json.md](./references/document-json.md). Read it before changing the parser.

## react-pdf pitfalls seen here

- A fixed-width text with `flex: 0` on top of a `flex: 1` style collapses to nothing: use `s.valueFixed` with a
  `width`.
- The built-in fonts (Helvetica, Times) only have WinAnsi characters: write "No." not "№"; draw ticks and
  crosses as SVG (see `CheckBox` in `primitives.tsx`).
- Images must be PNG or JPEG data URLs (that is what `loadDocumentImages()` returns).
- Render a real PDF in a test and, for layout changes, look at it (`pnpm forms:pdf` regenerates the built-in
  samples in `Tenant Forms/PDF/`).

## The editor page

`app/[slug]/(editor)/forms/templates/[templateId]/document/` is a full-screen route group without the sidebar
(`requirePage(slug, 'forms.manage')` in the page). `DocumentStudioClient` owns saving:

- Autosave: about 1.2 s after a change, PATCH `draftSchema` with header `x-no-progress: 1` (no top bar). A
  refused draft shows its error and waits for the next change instead of retrying in a loop.
- The PATCH route logs draft-only changes to the Activity Log at most once per 30 minutes per person and
  template; publishing is always logged.
- Ctrl/Cmd+S saves; Publish and "PDF" (`…/blank?draft=1`) save first; leaving with unsaved changes asks.
- Preview renders `DocumentForm` as tenant or staff with sample merge values and can run
  `validateFormData(…, { mode: 'submit' })`.
- Template settings, supporting documents and versions stay on `app/[slug]/(admin)/forms/templates/[templateId]`,
  which shows a summary card and "Open editor" for document forms.

## Not built (decide with the user before starting)

Live pagination while typing, `.docx` import/export, filling an uploaded PDF (overlay), real-time co-editing,
e-signature certificates. Tiptap Pro/Cloud extensions (Pages, Conversion, Comments, AI, Collaboration) need a paid
account and are not used.

## Verify

`pnpm typecheck`, `pnpm test` (at least `tests/forms/document*.test.ts`), `pnpm audit:tenant`, and `pnpm build`
when routes or pages change. Then try it in the browser: write a form with the new block, publish, fill it in as a
tenant, review it as staff, and compare the PDF with the editor.
