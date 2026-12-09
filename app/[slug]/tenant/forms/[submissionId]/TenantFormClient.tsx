'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Eye, FileText, Info, Paperclip, Send, Trash2, X } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import FormRenderer from '@/components/forms/FormRenderer'
import DocumentForm from '@/components/forms/document/DocumentForm'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import UploadProgress from '@/components/ui/UploadProgress'
import { uploadWithProgress } from '@/lib/progress/upload'
import type { FormData, FormSchema, FormValue, RequiredDocument } from '@/lib/forms/schema'
import type { ClientFormFile } from '@/lib/forms/server'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type FormOrigin, type FormStatus } from '@/lib/forms/status'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface FormHistoryItem {
  id: string
  type: string
  by: string | null
  remarks: string | null
  at: string
}

interface FormSummary {
  id: string
  name: string
  instructions: string | null
  status: FormStatus
  origin: FormOrigin
  controlNo: string | null
  revision: number
  dueAt: string | null
  overdue: boolean
  requestedBy: string | null
  requestNote: string | null
  workOrder: { id: string; number: string } | null
  decisionRemarks: string | null
  decidedAt: string | null
  submittedAt: string | null
  seenAt: string | null
}

interface Props {
  slug: string
  form: FormSummary
  schema: FormSchema
  initialValues: FormData
  documents: RequiredDocument[]
  files: ClientFormFile[]
  notices: string[]
  history: FormHistoryItem[]
  editable: boolean
  canDiscard: boolean
}

const AUTOSAVE_MS = 1500
const HISTORY_LABELS: Record<string, string> = {
  requested: 'Requested',
  created: 'Started',
  submitted: 'Submitted',
  resubmitted: 'Resubmitted',
  approved: 'Approved',
  returned: 'Returned for revision',
  rejected: 'Rejected',
  cancelled: 'Request cancelled',
}

const ACCEPT: Record<RequiredDocument['accept'], string> = {
  pdf: 'application/pdf',
  image: 'image/*',
  office: '.doc,.docx,.xls,.xlsx',
  any: 'application/pdf,image/*,.doc,.docx,.xls,.xlsx',
}

/** Filling in and following a tenant form (D38). Answers save automatically while the form is editable. */
export default function TenantFormClient({ slug, form, schema, initialValues, documents, files: initialFiles, notices, history, editable, canDiscard }: Props) {
  const router = useProgressRouter()
  const base = `/api/properties/${encodeURIComponent(slug)}/forms/submissions/${form.id}`
  const [values, setValues] = useState<FormData>(initialValues)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [files, setFiles] = useState(initialFiles)
  const [uploads, setUploads] = useState<Array<{ key: string; name: string; fraction: number }>>([])
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const dirty = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const valuesRef = useRef(values)
  valuesRef.current = values

  const save = useCallback(async () => {
    if (!dirty.current) return true
    dirty.current = false
    setSaveState('saving')
    try {
      const res = await fetch(base, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-no-progress': '1' },
        body: JSON.stringify({ data: valuesRef.current }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? 'Your changes could not be saved.')
      }
      setSaveState('saved')
      return true
    } catch (err) {
      dirty.current = true
      setSaveState('error')
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Your changes could not be saved.' })
      return false
    }
  }, [base])

  // Autosave after a pause in typing, and when leaving the page
  useEffect(() => {
    if (!editable) return
    const flush = () => void save()
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.clearTimeout(timer.current)
      void save()
    }
  }, [editable, save])

  function change(key: string, value: FormValue) {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
    dirty.current = true
    setSaveState('idle')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void save(), AUTOSAVE_MS)
  }

  async function submit() {
    window.clearTimeout(timer.current)
    setBusy('submit')
    setMessage(null)
    try {
      const res = await fetch(`${base}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: valuesRef.current }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.errors) {
          setErrors(data.errors)
          window.requestAnimationFrame(() => document.querySelector('[role="alert"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
        }
        throw new Error(data.error ?? 'The form could not be submitted.')
      }
      dirty.current = false
      setMessage({ type: 'success', text: `Submitted${data.controlNo ? ` — No. ${data.controlNo}` : ''}. The property management office will review it.` })
      router.refresh()
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The form could not be submitted.' })
    } finally {
      setBusy(null)
    }
  }

  async function upload(document: RequiredDocument, list: FileList | null) {
    for (const file of Array.from(list ?? [])) {
      const key = `${Date.now()}-${file.name}`
      setUploads((current) => [...current, { key, name: file.name, fraction: 0 }])
      const body = new window.FormData()
      body.append('file', file)
      body.append('requirementKey', document.key)
      try {
        const res = await uploadWithProgress<{ file?: ClientFormFile; error?: string }>(`${base}/files`, body, {
          onProgress: (fraction) => setUploads((current) => current.map((item) => (item.key === key ? { ...item, fraction } : item))),
        })
        if (res.ok && res.data?.file) {
          setFiles((current) => [...current, res.data!.file!])
          setErrors((current) => {
            const next = { ...current }
            delete next[`document:${document.key}`]
            return next
          })
        } else setMessage({ type: 'error', text: res.data?.error ?? `${file.name} could not be uploaded.` })
      } catch {
        setMessage({ type: 'error', text: `${file.name} could not be uploaded.` })
      } finally {
        setUploads((current) => current.filter((item) => item.key !== key))
      }
    }
  }

  async function removeFile(file: ClientFormFile) {
    setBusy(`file-${file.id}`)
    const res = await fetch(`${base}/files/${file.id}`, { method: 'DELETE' })
    setBusy(null)
    if (res.ok) setFiles((current) => current.filter((item) => item.id !== file.id))
    else setMessage({ type: 'error', text: 'The file could not be removed.' })
  }

  const pdfHref = `${base}/pdf`
  const returned = form.status === 'returned'

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/tenant/forms`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Forms
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', FORM_STATUS_STYLES[form.status])}>{FORM_STATUS_LABELS[form.status]}</span>
              {form.overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span>}
              {form.controlNo && <span className="text-xs font-medium text-gray-500">No. {form.controlNo}</span>}
            </div>
            <h2 className="mt-2 text-xl font-bold text-gray-900">{form.name}</h2>
            <p className="mt-0.5 text-sm text-gray-500">
              {[
                form.origin === 'requested' ? `Requested by ${form.requestedBy ?? 'the property management office'}` : null,
                form.dueAt ? `due ${formatPHTDateTime(form.dueAt)}` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              {form.workOrder && (
                <>
                  {' · '}
                  <Link href={`/${slug}/tenant/service-requests/${form.workOrder.id}`} className="text-green-700 hover:underline">
                    {form.workOrder.number}
                  </Link>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!editable && (
              <>
                <a href={pdfHref} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  <Eye className="h-4 w-4" /> View PDF
                </a>
                <a href={`${pdfHref}?download=1`} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  <Download className="h-4 w-4" /> Download
                </a>
              </>
            )}
          </div>
        </div>
      </div>

      {message && (
        <div role={message.type === 'error' ? 'alert' : 'status'} className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}>
          {message.text}
        </div>
      )}

      {returned && form.decisionRemarks && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <p className="font-medium">Returned for revision{form.decidedAt ? ` on ${formatPHTDateTime(form.decidedAt)}` : ''}</p>
            <p className="mt-0.5 whitespace-pre-line text-amber-800">{form.decisionRemarks}</p>
          </div>
        </div>
      )}
      {form.status === 'rejected' && form.decisionRemarks && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <p className="font-medium">Rejected</p>
          <p className="mt-0.5 whitespace-pre-line">{form.decisionRemarks}</p>
        </div>
      )}
      {form.status === 'pending' && (
        <p className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm text-gray-600">
          {form.seenAt ? (
            <>
              <CheckCircle2 className="h-4 w-4 text-green-600" aria-hidden="true" /> Seen by the property management office on {formatPHTDateTime(form.seenAt)}
            </>
          ) : (
            <>
              <Eye className="h-4 w-4 text-gray-400" aria-hidden="true" /> Submitted{form.submittedAt ? ` ${formatPHTDateTime(form.submittedAt)}` : ''}. Not yet seen by the property management office.
            </>
          )}
        </p>
      )}

      {(form.requestNote || form.instructions || notices.length > 0) && (
        <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
          {form.requestNote && (
            <p className="flex gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
              <span className="whitespace-pre-line">
                <span className="font-medium">Note from {form.requestedBy ?? 'the property'}:</span> {form.requestNote}
              </span>
            </p>
          )}
          {form.instructions && <p className="whitespace-pre-line text-gray-600">{form.instructions}</p>}
          {notices.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-gray-600">
              {notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <section className="rounded-xl border border-gray-200 bg-white p-5">
        {schema.layout === 'document' ? (
          <DocumentForm schema={schema} values={values} onChange={editable ? change : undefined} errors={errors} editable={editable ? 'tenant' : 'none'} idPrefix={`form-${form.id}`} controlNo={form.controlNo} />
        ) : (
          <FormRenderer schema={schema} values={values} onChange={editable ? change : undefined} errors={errors} editable={editable ? 'tenant' : 'none'} idPrefix={`form-${form.id}`} />
        )}
      </section>

      {documents.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Paperclip className="h-4 w-4 text-gray-400" aria-hidden="true" /> Supporting documents
          </h3>
          <ul className="space-y-4">
            {documents.map((document) => {
              const attached = files.filter((file) => file.requirementKey === document.key)
              const error = errors[`document:${document.key}`]
              return (
                <li key={document.key}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-gray-800">
                      {document.label}
                      {document.required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
                      <span className="ml-2 text-xs font-normal text-gray-400">up to {document.maxFiles}</span>
                    </p>
                    {editable && attached.length < document.maxFiles && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-green-600 hover:text-green-700">
                        <Paperclip className="h-3.5 w-3.5" /> Attach
                        <input type="file" multiple accept={ACCEPT[document.accept]} className="sr-only" onChange={(event) => { void upload(document, event.target.files); event.target.value = '' }} />
                      </label>
                    )}
                  </div>
                  {attached.length > 0 ? (
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {attached.map((file) => (
                        <li key={file.id} className="flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 pr-1">
                          <a href={file.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-gray-700 hover:text-green-700">
                            <FileText className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
                            <span className="max-w-[14rem] truncate">{file.name}</span>
                          </a>
                          {editable && (
                            <button type="button" className="rounded p-1 text-gray-400 hover:text-red-600" aria-label={`Remove ${file.name}`} disabled={busy === `file-${file.id}`} onClick={() => void removeFile(file)}>
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs text-gray-400">No file attached.</p>
                  )}
                  {error && <p className="mt-1 text-xs font-medium text-red-600" role="alert">{error}</p>}
                </li>
              )
            })}
          </ul>
          {uploads.map((item) => (
            <UploadProgress key={item.key} label={`Uploading ${item.name}`} fraction={item.fraction} className="mt-3 max-w-sm" />
          ))}
        </section>
      )}

      {editable && (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-white/95 px-4 py-3 backdrop-blur-sm sm:mx-0 sm:rounded-xl sm:border">
          <p className="text-xs text-gray-500" role="status" aria-live="polite">
            {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'All changes saved' : saveState === 'error' ? 'Not saved — check your connection' : 'Changes save automatically'}
          </p>
          <div className="flex gap-2">
            {canDiscard && (
              <button type="button" className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50" onClick={() => setConfirmDiscard(true)}>
                <Trash2 className="h-4 w-4" /> Delete draft
              </button>
            )}
            <BusyButton className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800" busy={busy === 'submit'} busyLabel="Submitting…" disabled={uploads.length > 0} onClick={() => void submit()}>
              <Send className="h-4 w-4" /> {returned ? 'Resubmit' : 'Submit'}
            </BusyButton>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-gray-900">History</h3>
          <ol className="space-y-3">
            {history.map((item) => (
              <li key={item.id} className="text-sm">
                <p className="text-gray-800">
                  <span className="font-medium">{HISTORY_LABELS[item.type] ?? item.type}</span>
                  {item.by ? ` by ${item.by}` : ''}
                </p>
                {item.remarks && <p className="mt-0.5 whitespace-pre-line text-gray-600">{item.remarks}</p>}
                <p className="text-xs text-gray-400">{formatPHTDateTime(item.at)}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <ConfirmDialog
        open={confirmDiscard}
        title="Delete draft"
        message="Delete this draft and its attachments? This cannot be undone."
        confirmLabel="Delete"
        danger
        busy={busy === 'discard'}
        onConfirm={async () => {
          setBusy('discard')
          dirty.current = false
          const res = await fetch(base, { method: 'DELETE' })
          setBusy(null)
          setConfirmDiscard(false)
          if (res.ok) router.push(`/${slug}/tenant/forms?tab=drafts`)
          else setMessage({ type: 'error', text: 'The draft could not be deleted.' })
        }}
        onCancel={() => setConfirmDiscard(false)}
      />
    </div>
  )
}
