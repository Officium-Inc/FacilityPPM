'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import type { JSONContent } from '@tiptap/react'
import { AlertTriangle, ArrowLeft, Check, CloudOff, Eye, FileText, Loader2, PencilLine, Rocket, Settings2, X } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import DocumentForm from '@/components/forms/document/DocumentForm'
import { PAPER_LABELS, PageLetterhead, paperSize, type DocumentLetterhead } from '@/components/forms/document/PaperPage'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import UploadProgress from '@/components/ui/UploadProgress'
import type { BuilderPage } from '@/lib/forms/builder'
import { parseTemplateSchema, type FormDocument } from '@/lib/forms/document'
import { applyPrefill, validateFormData, type FormData, type FormValue, type PrefillContext } from '@/lib/forms/schema'
import { uploadWithProgress } from '@/lib/progress/upload'
import { phtDate } from '@/lib/time'
import { cn } from '@/lib/utils'

interface Props {
  slug: string
  template: {
    id: string
    name: string
    enabled: boolean
    archived: boolean
    published: boolean
    currentVersion: number | null
    latestVersion: number
  }
  draft: { unpublished: boolean; error: string | null }
  document: FormDocument
  page: BuilderPage
  letterhead: DocumentLetterhead
}

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error'

/** The editor (Tiptap) loads only on this page, in the browser. */
const DocumentEditor = dynamic(() => import('@/components/forms/document/DocumentEditor'), {
  ssr: false,
  loading: () => (
    <div className="flex flex-1 items-center justify-center text-sm text-gray-500" role="status">
      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> Loading the editor…
    </div>
  ),
})

const AUTOSAVE_MS = 1200
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-green-800'
const SECONDARY = 'inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50'
const INPUT = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'

/** What merge fields show in the preview. */
const SAMPLE_CONTEXT: PrefillContext = {
  company: { name: 'Sample Company Inc.', legal_name: 'Sample Company Incorporated', main_phone: '(02) 8123 4567', business_address: 'Unit 1201, 12th Floor', floors: ['12th Floor'] },
  member: { name: 'Juan Dela Cruz', email: 'tenant@example.com', phone: '0917 123 4567' },
  representative: { name: 'Maria Santos', phone: '0918 765 4321', email: 'representative@example.com' },
  workOrderNumber: 'WO-0001',
  today: phtDate(),
}

function schemaInput(document: JSONContent, page: BuilderPage) {
  return { layout: 'document', page: { size: page.size, orientation: page.orientation }, ...(page.serial.trim() ? { serial: { label: page.serial.trim() } } : {}), document }
}

/**
 * The document form editor page (D38): the form's page in the middle of the window, saved as a draft while you
 * type. Publishing makes the draft the version new forms use; settings stay on the template page.
 */
export default function DocumentStudioClient({ slug, template, draft, document: initialDocument, page: initialPage, letterhead }: Props) {
  const router = useProgressRouter()
  const api = `/api/properties/${encodeURIComponent(slug)}/forms/templates/${template.id}`
  const settingsHref = `/${slug}/forms/templates/${template.id}`

  const [doc, setDoc] = useState<JSONContent>(initialDocument as unknown as JSONContent)
  const [page, setPage] = useState<BuilderPage>(initialPage)
  const [view, setView] = useState<'edit' | 'preview'>('edit')
  const [status, setStatus] = useState<SaveStatus>('saved')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [unpublished, setUnpublished] = useState(draft.unpublished)
  const [draftError, setDraftError] = useState(draft.error)
  const [versions, setVersions] = useState({ current: template.currentVersion, latest: template.latestVersion })
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [confirm, setConfirm] = useState<null | 'publish' | 'leave'>(null)
  const [publishing, setPublishing] = useState(false)
  const [upload, setUpload] = useState<number | null>(null)
  const [previewAs, setPreviewAs] = useState<'tenant' | 'staff'>('tenant')
  const [previewValues, setPreviewValues] = useState<FormData>({})
  const [previewErrors, setPreviewErrors] = useState<Record<string, string>>({})

  // Autosave: every change bumps the revision; a save covers the revision it started with
  const latest = useRef({ doc, page })
  latest.current = { doc, page }
  const revision = useRef(0)
  const savedRevision = useRef(0)
  const saving = useRef<Promise<boolean> | null>(null)
  const [tick, setTick] = useState(0)

  const markChanged = useCallback(() => {
    revision.current += 1
    setStatus('dirty')
    setTick((value) => value + 1)
  }, [])

  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) {
      await saving.current
      if (savedRevision.current === revision.current) return true
    }
    if (savedRevision.current === revision.current) return true
    const target = revision.current
    const run = (async () => {
      setStatus('saving')
      try {
        const res = await fetch(api, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'x-no-progress': '1' },
          body: JSON.stringify({ draftSchema: schemaInput(latest.current.doc, latest.current.page) }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'The draft could not be saved.')
        savedRevision.current = target
        setSaveError(null)
        setDraftError(null)
        setUnpublished(true)
        setSavedAt(new Date())
        setStatus(revision.current === target ? 'saved' : 'dirty')
        return true
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'The draft could not be saved.')
        setStatus('error')
        return false
      }
    })()
    saving.current = run
    const ok = await run
    saving.current = null
    return ok
  }, [api])

  // A refused draft (e.g. a choice without options) waits for the next change instead of retrying in a loop
  useEffect(() => {
    if (tick === 0 || status === 'saving' || status === 'error' || savedRevision.current === revision.current) return
    const timer = window.setTimeout(() => void save(), AUTOSAVE_MS)
    return () => window.clearTimeout(timer)
  }, [tick, status, save])

  // Ctrl/Cmd+S saves now; leaving with unsaved changes asks first
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    const onUnload = (event: BeforeUnloadEvent) => {
      if (savedRevision.current === revision.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [save])

  const changeDoc = useCallback(
    (next: JSONContent) => {
      setDoc(next)
      markChanged()
    },
    [markChanged]
  )

  function changePage(patch: Partial<BuilderPage>) {
    setPage((current) => ({ ...current, ...patch }))
    markChanged()
  }

  async function leave() {
    if (await save()) router.push(settingsHref)
    else setConfirm('leave')
  }

  async function previewPdf() {
    // Open the tab now (popup blockers allow it only during the click), then point it at the saved draft
    const tab = window.open('', '_blank')
    if (!(await save())) {
      tab?.close()
      return
    }
    if (tab) {
      tab.opener = null
      tab.location.href = `${api}/blank?draft=1`
    } else {
      window.open(`${api}/blank?draft=1`, '_blank', 'noopener')
    }
  }

  async function askPublish() {
    if (await save()) setConfirm('publish')
  }

  async function publish() {
    setPublishing(true)
    setMessage(null)
    try {
      const res = await fetch(`${api}/publish`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'The form could not be published.')
      const version = Number(data.version) || versions.latest + 1
      setVersions({ current: version, latest: version })
      setUnpublished(false)
      setMessage({
        type: 'success',
        text: template.enabled || template.archived ? `Published version ${version}. New forms use it right away.` : `Published version ${version}. Turn the form on in its settings so tenants and staff can use it.`,
      })
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The form could not be published.' })
    } finally {
      setPublishing(false)
      setConfirm(null)
    }
  }

  async function uploadImage(file: File): Promise<string | null> {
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

  // The preview: the document as tenants (or staff) will fill it in, merge fields with sample values
  const previewSchema = useMemo(() => {
    if (view !== 'preview') return null
    return parseTemplateSchema(schemaInput(doc, page), { normalizeImage: (src) => src })
  }, [view, doc, page])
  const previewData = useMemo(
    () => (previewSchema && 'schema' in previewSchema ? applyPrefill(previewSchema.schema, SAMPLE_CONTEXT, previewValues) : previewValues),
    [previewSchema, previewValues]
  )

  function checkPreview() {
    if (!previewSchema || !('schema' in previewSchema)) return
    const result = validateFormData(previewSchema.schema, previewData, { mode: 'submit', actor: previewAs })
    setPreviewErrors(result.errors)
    setMessage(
      Object.keys(result.errors).length === 0
        ? { type: 'success', text: previewAs === 'tenant' ? 'Everything required is filled in: a tenant could submit this.' : 'Everything the property fills in is complete.' }
        : null
    )
  }

  const paper = paperSize(page)
  const nextVersion = versions.latest + 1
  const statusChip = template.archived ? 'Archived' : template.enabled ? 'On' : 'Off'

  return (
    <>
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-3 sm:px-4">
        <button type="button" onClick={() => void leave()} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900" title="Back to the form's settings">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Settings</span>
        </button>
        <span className="h-6 w-px bg-gray-200" aria-hidden="true" />
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <FileText className="hidden h-5 w-5 shrink-0 text-green-700 sm:block" aria-hidden="true" />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-gray-900">{template.name}</h1>
            <p className="flex items-center gap-1.5 truncate text-xs text-gray-500">
              <span className={cn('rounded-full px-1.5 py-px font-medium', template.archived ? 'bg-gray-100 text-gray-500' : template.enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600')}>{statusChip}</span>
              {versions.current ? `Version ${versions.current}` : 'Not published'}
              {unpublished && versions.current ? ' · draft has changes' : ''}
            </p>
          </div>
        </div>

        <div className="hidden rounded-lg bg-gray-100 p-0.5 md:flex" role="group" aria-label="View">
          {(
            [
              ['edit', 'Edit', PencilLine],
              ['preview', 'Preview', Eye],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium', view === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
            >
              <Icon className="h-4 w-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          <SaveIndicator status={status} error={saveError} savedAt={savedAt} onRetry={() => void save()} />
          <div className="relative">
            <button type="button" className={cn(SECONDARY, 'px-2.5')} aria-expanded={setupOpen} aria-haspopup="dialog" onClick={() => setSetupOpen((open) => !open)} title="Page setup">
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              <span className="hidden lg:inline">Page</span>
            </button>
            {setupOpen && (
              <>
                <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label="Close page setup" onClick={() => setSetupOpen(false)} />
                <div className="absolute right-0 top-full z-40 mt-2 w-72 space-y-3 rounded-xl border border-gray-200 bg-white p-4 shadow-lg" role="dialog" aria-label="Page setup">
                  <label className="block text-xs font-medium text-gray-600">
                    Paper
                    <select className={INPUT} value={page.size} onChange={(event) => changePage({ size: event.target.value as BuilderPage['size'] })}>
                      {(Object.keys(PAPER_LABELS) as Array<BuilderPage['size']>).map((size) => (
                        <option key={size} value={size}>{PAPER_LABELS[size]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-gray-600">
                    Orientation
                    <select className={INPUT} value={page.orientation} onChange={(event) => changePage({ orientation: event.target.value as BuilderPage['orientation'] })}>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-gray-600">
                    Control number at the top right
                    <input className={INPUT} maxLength={20} placeholder="e.g. No. (empty: none)" value={page.serial} onChange={(event) => changePage({ serial: event.target.value })} />
                  </label>
                  <p className="text-xs text-gray-500">The letterhead comes from the property profile and the logo from Report Settings.</p>
                </div>
              </>
            )}
          </div>
          <button type="button" className={cn(SECONDARY, 'hidden px-2.5 sm:inline-flex')} onClick={() => void previewPdf()} title="Preview the PDF of the draft">
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span className="hidden lg:inline">PDF</span>
          </button>
          {!template.archived && (
            <BusyButton
              className={PRIMARY}
              busy={publishing}
              busyLabel="Publishing…"
              disabled={publishing || status === 'saving' || (!unpublished && status === 'saved') || Boolean(draftError && status === 'saved')}
              title={!unpublished && status === 'saved' ? 'Everything is published' : draftError ?? undefined}
              onClick={() => void askPublish()}
            >
              <Rocket className="h-4 w-4" aria-hidden="true" /> Publish
            </BusyButton>
          )}
        </div>
      </header>

      {(message || (draftError && status === 'saved')) && (
        <div
          role={message?.type === 'success' ? 'status' : 'alert'}
          className={cn('flex items-start gap-2 border-b px-4 py-2 text-sm', message?.type === 'success' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800')}
        >
          {message?.type !== 'success' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <p className="flex-1">{message?.text ?? `The draft cannot be published yet: ${draftError}`}</p>
          {message && (
            <button type="button" className="rounded p-0.5 hover:bg-black/5" aria-label="Dismiss" onClick={() => setMessage(null)}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        {/* Kept mounted in the preview, so undo history and the cursor survive */}
        <div className={cn('min-h-0 flex-1', view === 'edit' ? 'flex flex-col' : 'hidden')}>
          <DocumentEditor value={doc} onChange={changeDoc} onUploadImage={uploadImage} page={page} letterhead={letterhead} disabled={publishing} />
        </div>

        {view === 'preview' && (
          <div className="min-h-0 flex-1 overflow-auto bg-gray-100">
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-center gap-3 border-b border-gray-200 bg-white/95 px-4 py-2 text-sm backdrop-blur-sm">
              <span className="text-gray-500">Fill it in as</span>
              <div className="flex rounded-lg bg-gray-100 p-0.5" role="group" aria-label="Fill in as">
                {(
                  [
                    ['tenant', 'Tenant'],
                    ['staff', 'Property (review)'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={previewAs === id}
                    onClick={() => {
                      setPreviewAs(id)
                      setPreviewErrors({})
                    }}
                    className={cn('rounded-md px-3 py-1 font-medium', previewAs === id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800')}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button type="button" className={SECONDARY} onClick={checkPreview}>
                <Check className="h-4 w-4" aria-hidden="true" /> Check answers
              </button>
              <button
                type="button"
                className="text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline"
                onClick={() => {
                  setPreviewValues({})
                  setPreviewErrors({})
                }}
              >
                Clear
              </button>
            </div>
            <div className="flex justify-center px-4 py-8">
              <div className="w-full rounded-sm bg-white shadow-md ring-1 ring-gray-200" style={{ maxWidth: paper.width, minHeight: Math.min(paper.height, 900) }}>
                <PageLetterhead letterhead={letterhead} serial={page.serial} controlNo="0001" />
                <div className="px-6 pb-16 pt-6 sm:px-14">
                  {previewSchema && 'schema' in previewSchema ? (
                    <DocumentForm
                      schema={previewSchema.schema}
                      values={previewData}
                      errors={previewErrors}
                      onChange={(key: string, value: FormValue) => setPreviewValues((current) => ({ ...current, [key]: value }))}
                      editable={previewAs}
                      idPrefix="preview"
                      controlNo="0001"
                    />
                  ) : (
                    <p className="text-sm text-red-600">{previewSchema && 'error' in previewSchema ? previewSchema.error : 'Nothing to preview yet.'}</p>
                  )}
                </div>
              </div>
            </div>
            <p className="pb-8 text-center text-xs text-gray-400">Merge fields show sample values. Nothing you type here is saved.</p>
          </div>
        )}
      </div>

      {/* Small screens: the field panel needs more room */}
      <p className="shrink-0 border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800 md:hidden">The editor works best on a larger screen. Type / on the page to insert fields.</p>

      {upload !== null && (
        <div className="fixed bottom-4 left-4 z-40 w-64 rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
          <UploadProgress fraction={upload} label="Uploading image" />
        </div>
      )}

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'publish' ? `Publish version ${nextVersion}` : 'Leave the editor'}
        message={
          confirm === 'publish'
            ? `New forms use version ${nextVersion} right away; forms already started keep their version.`
            : `The latest changes could not be saved${saveError ? `: ${saveError}` : '.'} Leave anyway and lose them?`
        }
        confirmLabel={confirm === 'publish' ? 'Publish' : 'Leave'}
        busyLabel="Publishing…"
        danger={confirm === 'leave'}
        busy={publishing}
        onConfirm={() => {
          if (confirm === 'publish') void publish()
          else {
            savedRevision.current = revision.current
            setConfirm(null)
            router.push(settingsHref)
          }
        }}
        onCancel={() => setConfirm(null)}
      />
    </>
  )
}

function SaveIndicator({ status, error, savedAt, onRetry }: { status: SaveStatus; error: string | null; savedAt: Date | null; onRetry: () => void }) {
  if (status === 'error') {
    return (
      <button type="button" onClick={onRetry} className="inline-flex max-w-[16rem] items-center gap-1.5 truncate rounded-lg px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50" title={error ?? undefined}>
        <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">Not saved: {error}</span>
      </button>
    )
  }
  return (
    <span className="hidden items-center gap-1.5 whitespace-nowrap text-xs text-gray-500 sm:inline-flex" role="status" aria-live="polite">
      {status === 'saving' ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Saving…
        </>
      ) : status === 'dirty' ? (
        'Unsaved changes'
      ) : savedAt ? (
        <>
          <Check className="h-3.5 w-3.5 text-green-600" aria-hidden="true" /> Draft saved {savedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
        </>
      ) : (
        'Draft saved'
      )}
    </span>
  )
}
