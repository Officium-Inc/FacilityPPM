'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import type { JSONContent } from '@tiptap/react'
import Link from 'next/link'
import { AlertTriangle, Archive, ArchiveRestore, ArrowLeft, Eye, FileText, FileType2, Lock, Plus, Power, Rocket, Trash2, Upload } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import FieldBuilder from '@/components/forms/builder/FieldBuilder'
import FormRenderer from '@/components/forms/FormRenderer'
import DocumentForm from '@/components/forms/document/DocumentForm'
import { documentFromFields, parseTemplateSchema, type FormDocument } from '@/lib/forms/document'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import UploadProgress from '@/components/ui/UploadProgress'
import { DOCUMENT_ACCEPT_LABELS, previewSchema, toBuilderFields, toBuilderPage, toSchemaInput, type BuilderField, type BuilderPage } from '@/lib/forms/builder'
import type { FormData, FormSchema, FormValue, RequiredDocument } from '@/lib/forms/schema'
import { formatControlNo } from '@/lib/forms/schema'
import { uploadWithProgress } from '@/lib/progress/upload'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface BuiltinRequiredField {
  key: string
  label: string
  locked: boolean
  required: boolean
  defaultRequired: boolean
  conditional: boolean
}

export interface VersionItem {
  id: string
  version: number
  publishedAt: string
  publishedBy: string | null
  fields: number
  current: boolean
}

interface TemplateSummary {
  id: string
  kind: 'builtin' | 'custom'
  name: string
  description: string
  instructions: string
  enabled: boolean
  tenantCanStart: boolean
  audienceType: 'all' | 'companies'
  companyIds: string[]
  defaultReviewerId: string
  controlPrefix: string
  controlDigits: number
  nextControl: number
  controlUsed: boolean
  archived: boolean
  published: boolean
  referencePdf: { name: string; url: string } | null
}

interface Props {
  slug: string
  template: TemplateSummary
  draft: { unpublished: boolean; error: string | null }
  builtinFields: BuiltinRequiredField[]
  customSchema: FormSchema | null
  documents: RequiredDocument[]
  companies: Array<{ id: string; name: string; active: boolean }>
  reviewers: Array<{ id: string; name: string }>
  versions: VersionItem[]
}

type DocumentRow = Omit<RequiredDocument, 'key'> & { key: string; uid: string }

/** The document editor (Tiptap) loads only here, in the browser. */
const DocumentEditor = dynamic(() => import('@/components/forms/document/DocumentEditor'), {
  ssr: false,
  loading: () => <div className="h-96 animate-pulse rounded-xl bg-gray-100" aria-label="Loading the editor" />,
})

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'
const LABEL = 'mb-1 block text-sm font-medium text-gray-700'
const CARD = 'rounded-xl border border-gray-200 bg-white p-5'
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800'
const SECONDARY = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50'

let documentUid = 0
const withUid = (document: RequiredDocument): DocumentRow => ({ ...document, uid: `d${(documentUid += 1)}` })

/** Editing one form template (D38). Field and document changes are a draft until published as a new version. */
export default function TemplateEditorClient({ slug, template, draft, builtinFields, customSchema, documents: initialDocuments, companies, reviewers, versions }: Props) {
  const router = useProgressRouter()
  const api = `/api/properties/${encodeURIComponent(slug)}/forms/templates/${template.id}`
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const [settings, setSettings] = useState({
    name: template.name,
    description: template.description,
    instructions: template.instructions,
    tenantCanStart: template.tenantCanStart,
    audienceType: template.audienceType,
    companyIds: template.companyIds,
    defaultReviewerId: template.defaultReviewerId,
    controlPrefix: template.controlPrefix,
    controlDigits: template.controlDigits,
  })
  const [nextControl, setNextControl] = useState(String(template.nextControl))

  const [required, setRequired] = useState<Record<string, boolean>>(() => Object.fromEntries(builtinFields.map((field) => [field.key, field.required])))
  const [fields, setFields] = useState<BuilderField[]>(() => toBuilderFields(customSchema?.fields ?? []))
  // Document forms (D38): the form written as a document; field-list forms can be converted
  const [mode, setMode] = useState<'fields' | 'document'>(customSchema?.layout === 'document' ? 'document' : 'fields')
  const [docJson, setDocJson] = useState<JSONContent | null>(customSchema?.layout === 'document' && customSchema.document ? (customSchema.document as unknown as JSONContent) : null)
  const [editorKey, setEditorKey] = useState(0)
  const [page, setPage] = useState<BuilderPage>(() => toBuilderPage(customSchema))
  const [documents, setDocuments] = useState<DocumentRow[]>(() => initialDocuments.map(withUid))
  const [draftDirty, setDraftDirty] = useState(false)
  const [preview, setPreview] = useState(false)
  const [previewValues, setPreviewValues] = useState<FormData>({})
  const [upload, setUpload] = useState<number | null>(null)
  const [confirm, setConfirm] = useState<null | 'archive' | 'publish' | 'reference' | 'convert'>(null)

  const previewFormSchema = useMemo(() => (template.kind === 'custom' && preview && mode === 'fields' ? previewSchema(fields, page) : null), [template.kind, preview, mode, fields, page])
  // The document as the tenant will see it (images keep their file-route URLs in the preview)
  const previewDocument = useMemo(() => {
    if (template.kind !== 'custom' || !preview || mode !== 'document' || !docJson) return null
    return parseTemplateSchema({ layout: 'document', page, document: docJson }, { normalizeImage: (src) => src })
  }, [template.kind, preview, mode, docJson, page])
  const sample = formatControlNo(Number(nextControl) || template.nextControl, { prefix: settings.controlPrefix, digits: settings.controlDigits })

  async function send(key: string, method: string, path: string, body: unknown, success: string) {
    setBusy(key)
    setMessage(null)
    try {
      const res = await fetch(`${api}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error ?? 'The change could not be saved.')
      setMessage({ type: 'success', text: success })
      router.refresh()
      return data as Record<string, unknown>
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The change could not be saved.' })
      return null
    } finally {
      setBusy(null)
    }
  }

  function changeDraft<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setDraftDirty(true)
    }
  }

  async function saveDraft() {
    const body: Record<string, unknown> = { draftDocuments: documents.map(({ uid: _uid, ...document }) => document) }
    if (template.kind === 'custom') {
      body.draftSchema =
        mode === 'document'
          ? { layout: 'document', page: { size: page.size, orientation: page.orientation }, ...(page.serial.trim() ? { serial: { label: page.serial.trim() } } : {}), document: docJson }
          : toSchemaInput(fields, page)
    }
    else body.draftOverrides = { required: Object.fromEntries(builtinFields.filter((field) => !field.locked).map((field) => [field.key, required[field.key]])) }
    const result = await send('draft', 'PATCH', '', body, 'Draft saved. Publish it to use the changes.')
    if (result) setDraftDirty(false)
  }

  async function uploadDocumentImage(file: File): Promise<string | null> {
    const form = new window.FormData()
    form.append('file', file)
    setUpload(0)
    try {
      const res = await uploadWithProgress<{ url?: string; error?: string }>(`${api}/images`, form, { onProgress: setUpload })
      if (!res.ok || !res.data?.url) throw new Error(res.data?.error ?? 'The image could not be uploaded.')
      return res.data.url
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The image could not be uploaded.' })
      return null
    } finally {
      setUpload(null)
    }
  }

  /** Field list → document, keeping every key (answers already given still fit). Saved with the draft. */
  function convertToDocument() {
    const document: FormDocument = documentFromFields(previewSchema(fields, page))
    setDocJson(document as unknown as JSONContent)
    setMode('document')
    setPreview(false)
    setEditorKey((key) => key + 1)
    setDraftDirty(true)
  }

  async function uploadReference(file: File) {
    const form = new window.FormData()
    form.append('file', file)
    setUpload(0)
    setMessage(null)
    try {
      const res = await uploadWithProgress<{ error?: string }>(`${api}/reference`, form, { onProgress: setUpload })
      if (!res.ok) throw new Error(res.data?.error ?? 'The PDF could not be uploaded.')
      setMessage({ type: 'success', text: 'Reference PDF uploaded.' })
      router.refresh()
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The PDF could not be uploaded.' })
    } finally {
      setUpload(null)
    }
  }

  const status = template.archived ? 'Archived' : template.enabled ? 'On' : 'Off'

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/forms/templates`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Form templates
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', template.archived ? 'bg-gray-100 text-gray-500' : template.enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600')}>{status}</span>
              {template.kind === 'builtin' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                  <Lock className="h-3 w-3" aria-hidden="true" /> Built-in layout
                </span>
              )}
              {versions[0] && <span className="text-xs text-gray-500">Version {versions.find((version) => version.current)?.version ?? versions[0].version}</span>}
            </div>
            <h2 className="mt-2 text-xl font-bold text-gray-900">{template.name}</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {template.published && (
              <a href={`${api}/blank`} target="_blank" rel="noopener noreferrer" className={SECONDARY}>
                <FileText className="h-4 w-4" /> Blank PDF
              </a>
            )}
            {!template.archived && (
              <BusyButton
                className={template.enabled ? SECONDARY : PRIMARY}
                busy={busy === 'enable'}
                busyLabel={template.enabled ? 'Turning off…' : 'Turning on…'}
                disabled={busy !== null || (!template.enabled && !template.published)}
                title={!template.published ? 'Publish the form first' : undefined}
                onClick={() => void send('enable', 'PATCH', '', { isEnabled: !template.enabled }, template.enabled ? 'The form is off: tenants can no longer start it and staff cannot request it.' : 'The form is on.')}
              >
                <Power className="h-4 w-4" /> {template.enabled ? 'Turn off' : 'Turn on'}
              </BusyButton>
            )}
          </div>
        </div>
      </div>

      {message && (
        <div role={message.type === 'error' ? 'alert' : 'status'} className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}>
          {message.text}
        </div>
      )}

      {(draft.unpublished || !template.published) && !template.archived && (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-2 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <div>
              <p className="font-medium">{template.published ? 'The draft has changes that are not published' : 'This form has not been published yet'}</p>
              <p className="text-amber-800">
                {draft.error ?? 'Forms already started keep their version; new forms use the published version.'}
                {draftDirty && ' Save the draft first.'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <a href={`${api}/blank?draft=1`} target="_blank" rel="noopener noreferrer" className={SECONDARY} aria-disabled={draftDirty}>
              <Eye className="h-4 w-4" /> Preview PDF
            </a>
            <BusyButton className={PRIMARY} busy={busy === 'publish'} busyLabel="Publishing…" disabled={busy !== null || draftDirty || Boolean(draft.error)} onClick={() => setConfirm('publish')}>
              <Rocket className="h-4 w-4" /> Publish
            </BusyButton>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <section className={CARD}>
            <h3 className="mb-4 text-sm font-semibold text-gray-900">Settings</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="tpl-name" className={LABEL}>Name</label>
                <input id="tpl-name" className={INPUT} maxLength={120} value={settings.name} onChange={(event) => setSettings({ ...settings, name: event.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="tpl-description" className={LABEL}>Description <span className="font-normal text-gray-400">(shown on the tenant&apos;s form list)</span></label>
                <input id="tpl-description" className={INPUT} maxLength={500} value={settings.description} onChange={(event) => setSettings({ ...settings, description: event.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="tpl-instructions" className={LABEL}>Instructions <span className="font-normal text-gray-400">(shown above the form)</span></label>
                <textarea id="tpl-instructions" rows={4} className={cn(INPUT, 'resize-y')} maxLength={4000} value={settings.instructions} onChange={(event) => setSettings({ ...settings, instructions: event.target.value })} />
              </div>
              <fieldset className="sm:col-span-2">
                <legend className={LABEL}>Who can use it</legend>
                <div className="flex flex-wrap gap-4 text-sm text-gray-700">
                  <label className="flex items-center gap-2">
                    <input type="radio" name="tpl-audience" className="text-green-600 focus:ring-green-500" checked={settings.audienceType === 'all'} onChange={() => setSettings({ ...settings, audienceType: 'all' })} /> All tenant companies
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="tpl-audience" className="text-green-600 focus:ring-green-500" checked={settings.audienceType === 'companies'} onChange={() => setSettings({ ...settings, audienceType: 'companies' })} /> Chosen companies
                  </label>
                </div>
                {settings.audienceType === 'companies' && (
                  <div className="mt-2 grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-gray-200 p-3 sm:grid-cols-2">
                    {companies.length === 0 && <p className="text-sm text-gray-400">No tenant companies yet.</p>}
                    {companies.map((company) => (
                      <label key={company.id} className="flex items-center gap-2 text-sm text-gray-700">
                        <input
                          type="checkbox"
                          className="rounded border-gray-300 text-green-600 focus:ring-green-500"
                          checked={settings.companyIds.includes(company.id)}
                          onChange={(event) =>
                            setSettings({ ...settings, companyIds: event.target.checked ? [...settings.companyIds, company.id] : settings.companyIds.filter((id) => id !== company.id) })
                          }
                        />
                        <span className={company.active ? undefined : 'text-gray-400'}>{company.name}</span>
                      </label>
                    ))}
                  </div>
                )}
                <p className="mt-1 text-xs text-gray-500">Staff can request any form that is on from any company&apos;s work order.</p>
              </fieldset>
              <label className="flex items-start gap-2 text-sm text-gray-700 sm:col-span-2">
                <input type="checkbox" className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500" checked={settings.tenantCanStart} onChange={(event) => setSettings({ ...settings, tenantCanStart: event.target.checked })} />
                <span>
                  Tenants can start this form themselves
                  <span className="block text-xs text-gray-500">When off, tenants fill it in only when staff request it.</span>
                </span>
              </label>
              <div>
                <label htmlFor="tpl-reviewer" className={LABEL}>Default reviewer</label>
                <select id="tpl-reviewer" className={INPUT} value={settings.defaultReviewerId} onChange={(event) => setSettings({ ...settings, defaultReviewerId: event.target.value })}>
                  <option value="">Anyone who reviews forms</option>
                  {reviewers.map((reviewer) => (
                    <option key={reviewer.id} value={reviewer.id}>{reviewer.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="tpl-prefix" className={LABEL}>Number prefix</label>
                  <input id="tpl-prefix" className={INPUT} maxLength={10} value={settings.controlPrefix} placeholder="e.g. ER" onChange={(event) => setSettings({ ...settings, controlPrefix: event.target.value.toUpperCase() })} />
                </div>
                <div>
                  <label htmlFor="tpl-digits" className={LABEL}>Digits</label>
                  <input id="tpl-digits" type="number" min={3} max={10} className={INPUT} value={settings.controlDigits} onChange={(event) => setSettings({ ...settings, controlDigits: Math.min(10, Math.max(3, Number(event.target.value) || 3)) })} />
                </div>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <BusyButton
                className={PRIMARY}
                busy={busy === 'settings'}
                busyLabel="Saving…"
                disabled={busy !== null}
                onClick={() =>
                  void send(
                    'settings',
                    'PATCH',
                    '',
                    {
                      name: settings.name,
                      description: settings.description,
                      instructions: settings.instructions,
                      tenantCanStart: settings.tenantCanStart,
                      audienceType: settings.audienceType,
                      ...(settings.audienceType === 'companies' ? { companyIds: settings.companyIds } : {}),
                      defaultReviewerId: settings.defaultReviewerId || null,
                      controlPrefix: settings.controlPrefix,
                      controlDigits: settings.controlDigits,
                    },
                    'Settings saved.'
                  )
                }
              >
                Save settings
              </BusyButton>
            </div>
          </section>

          <section className={CARD}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">{template.kind === 'builtin' ? 'Required fields' : mode === 'document' ? 'Document' : 'Fields'}</h3>
                <p className="text-xs text-gray-500">
                  {template.kind === 'builtin'
                    ? 'The wording and layout follow the original form. Fields with a lock are always required.'
                    : mode === 'document'
                      ? 'Write the form as it should read and put fields where the answers go. The PDF follows the document, under the property letterhead.'
                      : 'The form prints in a standard layout with the property letterhead.'}
                </p>
              </div>
              {template.kind === 'custom' && (
                <div className="flex flex-wrap gap-2">
                  {mode === 'fields' && (
                    <button type="button" className={SECONDARY} onClick={() => setConfirm('convert')}>
                      <FileType2 className="h-4 w-4" /> Convert to a document
                    </button>
                  )}
                  <button type="button" className={SECONDARY} onClick={() => setPreview((value) => !value)} aria-pressed={preview}>
                    <Eye className="h-4 w-4" /> {preview ? (mode === 'document' ? 'Edit document' : 'Edit fields') : 'Preview'}
                  </button>
                </div>
              )}
            </div>

            {template.kind === 'builtin' ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {builtinFields.map((field) => (
                  <li key={field.key}>
                    <label className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-sm', field.locked ? 'border-gray-100 bg-gray-50 text-gray-500' : 'border-gray-200 text-gray-800')}>
                      <input
                        type="checkbox"
                        className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500"
                        checked={field.locked || required[field.key]}
                        disabled={field.locked}
                        onChange={(event) => changeDraft(setRequired)({ ...required, [field.key]: event.target.checked })}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1">
                          {field.label}
                          {field.locked && <Lock className="h-3 w-3 shrink-0 text-gray-400" aria-label="Always required" />}
                        </span>
                        {field.conditional && <span className="block text-xs text-gray-500">Also required when the form&apos;s conditions apply</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : mode === 'document' ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-xs font-medium text-gray-600">
                    Paper
                    <select className={cn(INPUT, 'mt-1')} value={page.size} onChange={(event) => changeDraft(setPage)({ ...page, size: event.target.value as BuilderPage['size'] })}>
                      <option value="A4">A4</option>
                      <option value="LEGAL">Legal (8.5 × 14 in)</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    Orientation
                    <select className={cn(INPUT, 'mt-1')} value={page.orientation} onChange={(event) => changeDraft(setPage)({ ...page, orientation: event.target.value as BuilderPage['orientation'] })}>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium text-gray-600">
                    Control number at the top right
                    <input className={cn(INPUT, 'mt-1')} maxLength={20} placeholder="e.g. No. (empty: none)" value={page.serial} onChange={(event) => changeDraft(setPage)({ ...page, serial: event.target.value })} />
                  </label>
                </div>
                {preview ? (
                  <div className="rounded-lg border border-dashed border-gray-300 bg-white p-6">
                    {previewDocument && 'schema' in previewDocument ? (
                      <DocumentForm
                        schema={previewDocument.schema}
                        values={previewValues}
                        onChange={(key: string, value: FormValue) => setPreviewValues((current) => ({ ...current, [key]: value }))}
                        editable="tenant"
                        idPrefix="preview"
                        controlNo="0001"
                      />
                    ) : (
                      <p className="text-sm text-red-600">{previewDocument && 'error' in previewDocument ? previewDocument.error : 'Nothing to preview yet.'}</p>
                    )}
                  </div>
                ) : (
                  <DocumentEditor key={editorKey} value={docJson ?? { type: 'doc', content: [] }} onChange={changeDraft(setDocJson)} onUploadImage={uploadDocumentImage} disabled={busy !== null} />
                )}
                {upload !== null && <UploadProgress fraction={upload} label="Uploading image" className="max-w-xs" />}
              </div>
            ) : preview && previewFormSchema ? (
              <div className="rounded-lg border border-dashed border-gray-300 p-4">
                <FormRenderer
                  schema={previewFormSchema}
                  values={previewValues}
                  onChange={(key: string, value: FormValue) => setPreviewValues((current) => ({ ...current, [key]: value }))}
                  editable="tenant"
                  idPrefix="preview"
                />
              </div>
            ) : (
              <FieldBuilder fields={fields} page={page} onChange={changeDraft(setFields)} onPageChange={changeDraft(setPage)} disabled={busy !== null} />
            )}
          </section>

          <section className={CARD}>
            <h3 className="text-sm font-semibold text-gray-900">Supporting documents</h3>
            <p className="mb-4 text-xs text-gray-500">Files tenants attach before submitting (e.g. IDs of workers, permits).</p>
            {documents.length === 0 && <p className="mb-3 text-sm text-gray-400">None asked for.</p>}
            <ul className="space-y-3">
              {documents.map((document, index) => {
                const update = (patch: Partial<DocumentRow>) => changeDraft(setDocuments)(documents.map((item) => (item.uid === document.uid ? { ...item, ...patch } : item)))
                return (
                  <li key={document.uid} className="grid gap-2 rounded-lg border border-gray-200 p-3 sm:grid-cols-[minmax(0,1fr)_12rem_6rem_auto] sm:items-end">
                    <div>
                      <label htmlFor={`doc-${document.uid}-label`} className="mb-1 block text-xs font-medium text-gray-600">Document {index + 1}</label>
                      <input id={`doc-${document.uid}-label`} className={INPUT} maxLength={120} value={document.label} placeholder="e.g. Valid IDs of the workers" onChange={(event) => update({ label: event.target.value })} />
                    </div>
                    <div>
                      <label htmlFor={`doc-${document.uid}-accept`} className="mb-1 block text-xs font-medium text-gray-600">File types</label>
                      <select id={`doc-${document.uid}-accept`} className={INPUT} value={document.accept} onChange={(event) => update({ accept: event.target.value as RequiredDocument['accept'] })}>
                        {(Object.keys(DOCUMENT_ACCEPT_LABELS) as Array<RequiredDocument['accept']>).map((accept) => (
                          <option key={accept} value={accept}>{DOCUMENT_ACCEPT_LABELS[accept]}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`doc-${document.uid}-max`} className="mb-1 block text-xs font-medium text-gray-600">Up to</label>
                      <input id={`doc-${document.uid}-max`} type="number" min={1} max={10} className={INPUT} value={document.maxFiles} onChange={(event) => update({ maxFiles: Math.min(10, Math.max(1, Number(event.target.value) || 1)) })} />
                    </div>
                    <div className="flex items-center gap-3 pb-2">
                      <label className="flex items-center gap-1.5 text-sm text-gray-700">
                        <input type="checkbox" className="rounded border-gray-300 text-green-600 focus:ring-green-500" checked={document.required} onChange={(event) => update({ required: event.target.checked })} /> Required
                      </label>
                      <button type="button" className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600" aria-label={`Remove ${document.label || 'document'}`} onClick={() => changeDraft(setDocuments)(documents.filter((item) => item.uid !== document.uid))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
            {documents.length < 10 && (
              <button
                type="button"
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:border-green-600 hover:text-green-700"
                onClick={() => changeDraft(setDocuments)([...documents, withUid({ key: '', label: '', required: true, accept: 'any', maxFiles: 3 })])}
              >
                <Plus className="h-4 w-4" /> Add document
              </button>
            )}
          </section>

          <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white/95 px-4 py-3 backdrop-blur-sm">
            <p className="text-xs text-gray-500">{draftDirty ? 'Unsaved changes to the fields or documents' : 'Field and document changes are saved as a draft until you publish them.'}</p>
            <BusyButton className={PRIMARY} busy={busy === 'draft'} busyLabel="Saving…" disabled={busy !== null || !draftDirty} onClick={() => void saveDraft()}>
              Save draft
            </BusyButton>
          </div>
        </div>

        <aside className="space-y-6">
          <section className={CARD}>
            <h3 className="mb-1 text-sm font-semibold text-gray-900">Control numbers</h3>
            <p className="mb-3 text-xs text-gray-500">Given when a form is first submitted. To continue a paper series, set the next number; numbers never go back.</p>
            <label htmlFor="tpl-next" className="mb-1 block text-xs font-medium text-gray-600">Next number</label>
            <div className="flex gap-2">
              <input id="tpl-next" type="number" min={template.nextControl} className={INPUT} value={nextControl} onChange={(event) => setNextControl(event.target.value)} />
              <BusyButton
                className={SECONDARY}
                busy={busy === 'control'}
                busyLabel="Setting…"
                disabled={busy !== null || !Number.isInteger(Number(nextControl)) || Number(nextControl) <= template.nextControl}
                onClick={() => void send('control', 'POST', '/control-floor', { next: Number(nextControl) }, 'Next control number set.')}
              >
                Set
              </BusyButton>
            </div>
            <p className="mt-2 text-xs text-gray-500">The next form will be No. <span className="font-mono font-medium text-red-700">{sample}</span></p>
          </section>

          <section className={CARD}>
            <h3 className="mb-1 text-sm font-semibold text-gray-900">Reference PDF</h3>
            <p className="mb-3 text-xs text-gray-500">The original form, for reference. Tenants fill in the digital form.</p>
            {template.referencePdf ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
                <a href={template.referencePdf.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1.5 text-sm text-gray-700 hover:text-green-700">
                  <FileText className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                  <span className="truncate">{template.referencePdf.name}</span>
                </a>
                <button type="button" className="rounded p-1 text-gray-400 hover:text-red-600" aria-label="Remove the reference PDF" onClick={() => setConfirm('reference')}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ) : null}
            <label className={cn(SECONDARY, 'mt-3 cursor-pointer', upload !== null && 'pointer-events-none opacity-50')}>
              <Upload className="h-4 w-4" /> {template.referencePdf ? 'Replace PDF' : 'Upload PDF'}
              <input type="file" accept="application/pdf" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadReference(file) }} />
            </label>
            {upload !== null && <UploadProgress fraction={upload} label="Uploading PDF" className="mt-3" />}
          </section>

          <section className={CARD}>
            <h3 className="mb-3 text-sm font-semibold text-gray-900">Versions</h3>
            {versions.length === 0 ? (
              <p className="text-sm text-gray-400">Not published yet.</p>
            ) : (
              <ol className="space-y-3">
                {versions.map((version) => (
                  <li key={version.id} className="text-sm">
                    <p className="font-medium text-gray-800">
                      Version {version.version}
                      {version.current && <span className="ml-1.5 rounded-full bg-green-100 px-1.5 py-0.5 text-[11px] font-medium text-green-700">current</span>}
                    </p>
                    <p className="text-xs text-gray-500">
                      {formatPHTDateTime(version.publishedAt)}
                      {version.publishedBy ? ` · ${version.publishedBy}` : ' · set up automatically'} · {version.fields} fields
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className={CARD}>
            <h3 className="mb-1 text-sm font-semibold text-gray-900">{template.archived ? 'Archived' : 'Archive'}</h3>
            <p className="mb-3 text-xs text-gray-500">
              {template.archived ? 'Restore the form to use it again. It stays off until you turn it on.' : 'Archiving turns the form off and moves it to the archived list. Submitted forms are kept.'}
            </p>
            <BusyButton
              className={SECONDARY}
              busy={busy === 'archive'}
              busyLabel={template.archived ? 'Restoring…' : 'Archiving…'}
              disabled={busy !== null}
              onClick={() => (template.archived ? void send('archive', 'PATCH', '', { archived: false }, 'The form was restored.') : setConfirm('archive'))}
            >
              {template.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} {template.archived ? 'Restore' : 'Archive'}
            </BusyButton>
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'publish' ? 'Publish a new version' : confirm === 'archive' ? 'Archive form' : confirm === 'convert' ? 'Convert to a document' : 'Remove reference PDF'}
        message={
          confirm === 'convert'
            ? 'Turn this form into a document you can write around its fields? Every field keeps its key, so answers given before still fit. Nothing changes until you save the draft and publish it.'
            : confirm === 'publish'
            ? `Publish version ${(versions[0]?.version ?? 0) + 1}? New forms use it right away; forms already started keep their version.`
            : confirm === 'archive'
              ? 'Archive this form? It is turned off; tenants can no longer start it and staff can no longer request it.'
              : 'Remove the reference PDF?'
        }
        confirmLabel={confirm === 'publish' ? 'Publish' : confirm === 'archive' ? 'Archive' : confirm === 'convert' ? 'Convert' : 'Remove'}
        danger={confirm !== 'publish' && confirm !== 'convert'}
        busy={busy !== null}
        onConfirm={async () => {
          if (confirm === 'convert') convertToDocument()
          else if (confirm === 'publish') await send('publish', 'POST', '/publish', {}, 'Published. New forms use this version.')
          else if (confirm === 'archive') await send('archive', 'PATCH', '', { archived: true }, 'The form was archived.')
          else await send('reference', 'DELETE', '/reference', undefined, 'Reference PDF removed.')
          setConfirm(null)
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  )
}
