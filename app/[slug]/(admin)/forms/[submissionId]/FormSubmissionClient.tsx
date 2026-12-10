'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Ban, CheckCircle2, Download, ExternalLink, Eye, EyeOff, FileText, RotateCcw, UserCheck, XCircle } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import FormRenderer from '@/components/forms/FormRenderer'
import DocumentForm from '@/components/forms/document/DocumentForm'
import BusyButton from '@/components/ui/BusyButton'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import type { FormData, FormSchema, FormValue, RequiredDocument } from '@/lib/forms/schema'
import type { ClientFormFile } from '@/lib/forms/server'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type DecisionAction, type FormOrigin, type FormStatus } from '@/lib/forms/status'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface SubmissionEvent {
  id: string
  type: string
  revision: number
  by: string | null
  role: string | null
  remarks: string | null
  at: string
}

export interface RevisionItem {
  revision: number
  submittedAt: string
  submittedBy: string | null
  /** Labels of the answers changed since the previous revision; null for the first. */
  changed: string[] | null
}

interface SubmissionSummary {
  id: string
  name: string
  status: FormStatus
  origin: FormOrigin
  controlNo: string | null
  revision: number
  company: { id: string; name: string } | null
  workOrder: { id: string; number: string; title: string | null } | null
  requestedBy: string | null
  requestNote: string | null
  dueAt: string | null
  overdue: boolean
  submittedAt: string | null
  firstSubmittedAt: string | null
  decidedAt: string | null
  decidedBy: string | null
  decisionRemarks: string | null
  seenAt: string | null
  seenBy: string | null
  reviewerId: string | null
}

interface Props {
  slug: string
  submission: SubmissionSummary
  summary: Array<{ label: string; value: string }>
  schema: FormSchema
  values: FormData
  files: ClientFormFile[]
  documents: RequiredDocument[]
  events: SubmissionEvent[]
  revisions: RevisionItem[]
  reviewers: Array<{ id: string; name: string }>
  hasPdf: boolean
  canDecide: boolean
  canAssign: boolean
  canCancel: boolean
  markSeen: boolean
}

const EVENT_LABELS: Record<string, string> = {
  requested: 'Requested from the tenant',
  created: 'Started by the tenant',
  submitted: 'Submitted',
  resubmitted: 'Resubmitted',
  seen: 'Seen',
  approved: 'Approved',
  returned: 'Returned for revision',
  rejected: 'Rejected',
  reviewer_assigned: 'Reviewer assigned',
  cancelled: 'Request cancelled',
  reminder_sent: 'Deadline reminder sent',
}

const DECISIONS: Array<{ action: DecisionAction; label: string; busy: string; icon: typeof CheckCircle2; className: string }> = [
  { action: 'approve', label: 'Approve', busy: 'Approving…', icon: CheckCircle2, className: 'bg-green-700 text-white hover:bg-green-800' },
  { action: 'return', label: 'Return for revision', busy: 'Returning…', icon: RotateCcw, className: 'border border-amber-300 bg-white text-amber-800 hover:bg-amber-50' },
  { action: 'reject', label: 'Reject', busy: 'Rejecting…', icon: XCircle, className: 'border border-red-300 bg-white text-red-700 hover:bg-red-50' },
]

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-900">{children}</dd>
    </div>
  )
}

/**
 * The form's PDF in the page (the browser's own viewer). It needs the site to allow framing by its own pages
 * (`frame-ancestors 'self'` in vercel.json). Phones can't show a PDF inside a page: they get the open button.
 */
function PdfPreview({ url, title }: { url: string; title: string }) {
  const [loaded, setLoaded] = useState(false)
  // Not loaded at all on phones (a hidden frame would still create the PDF)
  const [wide, setWide] = useState(false)
  useEffect(() => setWide(window.matchMedia('(min-width: 640px)').matches), [])
  return (
    <>
      <div className="relative hidden h-[70vh] bg-gray-100 sm:block">
        {!loaded && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8" role="status" aria-live="polite">
            <div className="h-full max-h-[28rem] w-full max-w-md animate-pulse rounded bg-white/80 shadow-sm" />
            <p className="text-xs text-gray-500">Preparing the PDF…</p>
          </div>
        )}
        {wide && <iframe src={`${url}#view=FitH`} title={title} className={cn('h-full w-full', !loaded && 'opacity-0')} onLoad={() => setLoaded(true)} />}
      </div>
      <div className="flex items-center justify-between gap-3 px-5 py-4 text-sm text-gray-600 sm:hidden">
        <span>The preview needs a larger screen.</span>
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50">
          <ExternalLink className="h-4 w-4" /> Open PDF
        </a>
      </div>
    </>
  )
}

/** Staff view of one form submission (D38). Opening a pending form marks it seen once per revision. */
export default function FormSubmissionClient({
  slug,
  submission,
  summary,
  schema,
  values,
  files,
  documents,
  events,
  revisions,
  reviewers,
  hasPdf,
  canDecide,
  canAssign,
  canCancel,
  markSeen,
}: Props) {
  const router = useProgressRouter()
  const api = `/api/properties/${encodeURIComponent(slug)}/forms/submissions/${submission.id}`
  const pdfUrl = `${api}/pdf`
  const [staffValues, setStaffValues] = useState<FormData>(() =>
    Object.fromEntries(schema.fields.filter((field) => field.filledBy === 'staff').map((field) => [field.key, values[field.key] ?? null]))
  )
  const [staffErrors, setStaffErrors] = useState<Record<string, string>>({})
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [reviewerId, setReviewerId] = useState(submission.reviewerId ?? '')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [showPreview, setShowPreview] = useState(true)
  const seenSent = useRef(false)
  const hasStaffFields = schema.fields.some((field) => field.filledBy === 'staff')

  // Marked seen from the browser after the page is on screen, never while rendering (prefetches must not count)
  useEffect(() => {
    if (!markSeen || seenSent.current) return
    seenSent.current = true
    void fetch(`${api}/seen`, { method: 'POST', headers: { 'x-no-progress': '1' } })
  }, [api, markSeen])

  async function post(path: string, body: unknown, key: string, success: string) {
    setBusy(key)
    setMessage(null)
    try {
      const res = await fetch(`${api}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.errors) setStaffErrors(data.errors)
        throw new Error(data.error ?? 'The action failed.')
      }
      setMessage({ type: 'success', text: success })
      router.refresh()
      return true
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'The action failed.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  async function decide(action: DecisionAction) {
    if (action !== 'approve' && !remarks.trim()) {
      setMessage({ type: 'error', text: action === 'return' ? 'Tell the tenant what to change in the remarks.' : 'Give the reason for rejecting in the remarks.' })
      document.getElementById('decision-remarks')?.focus()
      return
    }
    const labels = { approve: 'Approved. The tenant has been notified.', return: 'Returned to the tenant for revision.', reject: 'Rejected. The tenant has been notified.' }
    const ok = await post('/decision', { action, remarks: remarks.trim(), data: staffValues }, action, labels[action])
    if (ok) setRemarks('')
  }

  const timeline = [
    submission.requestedBy && submission.origin === 'requested' ? `Requested by ${submission.requestedBy}` : null,
    submission.firstSubmittedAt ? `First submitted ${formatPHTDateTime(submission.firstSubmittedAt)}` : null,
  ].filter(Boolean)

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/forms`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Form Submissions
        </Link>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', FORM_STATUS_STYLES[submission.status])}>{FORM_STATUS_LABELS[submission.status]}</span>
              {submission.overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span>}
              {submission.controlNo && <span className="text-xs font-medium text-gray-500">No. {submission.controlNo}</span>}
              {submission.revision > 1 && <span className="text-xs text-gray-500">Revision {submission.revision}</span>}
            </div>
            <h2 className="mt-2 text-xl font-bold text-gray-900">{submission.name}</h2>
            <p className="mt-0.5 text-sm text-gray-500">
              {submission.company ? (
                <Link href={`/${slug}/companies/${submission.company.id}`} className="text-green-700 hover:underline">
                  {submission.company.name}
                </Link>
              ) : (
                'Company'
              )}
              {timeline.length > 0 && <> · {timeline.join(' · ')}</>}
            </p>
          </div>
          {hasPdf && (
            <div className="flex flex-wrap gap-2">
              <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                <ExternalLink className="h-4 w-4" /> Open PDF to print
              </a>
              <a href={`${pdfUrl}?download=1`} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                <Download className="h-4 w-4" /> Download
              </a>
            </div>
          )}
        </div>
      </div>

      {message && (
        <div role={message.type === 'error' ? 'alert' : 'status'} className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}>
          {message.text}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {hasPdf && (
            <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="flex items-center justify-between border-b border-gray-100 px-5 py-3">
                <h3 className="text-sm font-semibold text-gray-900">PDF preview</h3>
                <button type="button" className="text-xs font-medium text-gray-500 hover:text-gray-700" onClick={() => setShowPreview((value) => !value)} aria-expanded={showPreview}>
                  {showPreview ? 'Hide' : 'Show'}
                </button>
              </div>
              {showPreview && <PdfPreview key={`${submission.status}-${submission.revision}-${submission.decidedAt ?? ''}`} url={pdfUrl} title={`${submission.name} PDF`} />}
            </section>
          )}

          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h3 className="mb-4 text-sm font-semibold text-gray-900">Answers</h3>
            {schema.layout === 'document' ? (
              <DocumentForm schema={schema} values={values} editable="none" idPrefix={`view-${submission.id}`} controlNo={submission.controlNo} />
            ) : (
              <FormRenderer schema={schema} values={values} editable="none" idPrefix={`view-${submission.id}`} />
            )}
          </section>

          {documents.length > 0 && (
            <section className="rounded-xl border border-gray-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-gray-900">Supporting documents</h3>
              <ul className="space-y-3">
                {documents.map((document) => {
                  const attached = files.filter((file) => file.requirementKey === document.key)
                  return (
                    <li key={document.key}>
                      <p className="text-sm font-medium text-gray-800">
                        {document.label}
                        {document.required && <span className="ml-1.5 text-xs font-normal text-gray-400">required</span>}
                      </p>
                      {attached.length ? (
                        <ul className="mt-1.5 flex flex-wrap gap-2">
                          {attached.map((file) => (
                            <li key={file.id}>
                              <a href={file.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs text-gray-700 hover:text-green-700">
                                <FileText className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
                                <span className="max-w-[16rem] truncate">{file.name}</span>
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-xs text-gray-400">None attached.</p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          {canDecide && (
            <section className="rounded-xl border border-gray-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-gray-900">Decision</h3>
              {hasStaffFields && (
                <div className="mb-4">
                  <FormRenderer
                    schema={schema}
                    values={staffValues}
                    onChange={(key: string, value: FormValue) => {
                      setStaffValues((current) => ({ ...current, [key]: value }))
                      setStaffErrors((current) => {
                        const next = { ...current }
                        delete next[key]
                        return next
                      })
                    }}
                    errors={staffErrors}
                    editable="staff"
                    onlyStaffFields
                    idPrefix={`decide-${submission.id}`}
                  />
                </div>
              )}
              <label htmlFor="decision-remarks" className="mb-1 block text-xs font-medium text-gray-700">
                Remarks <span className="font-normal text-gray-400">(required to return or reject)</span>
              </label>
              <textarea
                id="decision-remarks"
                rows={3}
                maxLength={2000}
                value={remarks}
                onChange={(event) => setRemarks(event.target.value)}
                className="w-full resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                placeholder="Shown to the tenant"
              />
              <div className="mt-3 flex flex-col gap-2">
                {DECISIONS.map((decision) => (
                  <BusyButton
                    key={decision.action}
                    className={cn('inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium', decision.className)}
                    busy={busy === decision.action}
                    busyLabel={decision.busy}
                    disabled={busy !== null}
                    onClick={() => void decide(decision.action)}
                  >
                    <decision.icon className="h-4 w-4" /> {decision.label}
                  </BusyButton>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-gray-900">Details</h3>
            <dl className="space-y-3">
              {summary.map((item) => (
                <Detail key={item.label} label={item.label}>{item.value}</Detail>
              ))}
              {submission.workOrder && (
                <Detail label="Work order">
                  <Link href={`/${slug}/work-orders/${submission.workOrder.id}`} className="text-green-700 hover:underline">
                    {submission.workOrder.number}
                  </Link>
                  {submission.workOrder.title && <span className="block text-xs text-gray-500">{submission.workOrder.title}</span>}
                </Detail>
              )}
              {submission.dueAt && (
                <Detail label="Deadline">
                  <span className={submission.overdue ? 'font-medium text-red-700' : undefined}>{formatPHTDateTime(submission.dueAt)}</span>
                </Detail>
              )}
              {submission.requestNote && (
                <Detail label="Instructions to the tenant">
                  <span className="whitespace-pre-line">{submission.requestNote}</span>
                </Detail>
              )}
              {submission.submittedAt && <Detail label="Last submitted">{formatPHTDateTime(submission.submittedAt)}</Detail>}
              {submission.status === 'pending' && (
                <Detail label="Seen">
                  <span className="inline-flex items-center gap-1.5">
                    {submission.seenAt ? <Eye className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" /> : <EyeOff className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />}
                    {submission.seenAt ? `${submission.seenBy ?? 'Staff'}, ${formatPHTDateTime(submission.seenAt)}` : 'Not yet'}
                  </span>
                </Detail>
              )}
              {submission.decidedAt && (
                <Detail label="Decision">
                  {FORM_STATUS_LABELS[submission.status]} by {submission.decidedBy ?? 'staff'}, {formatPHTDateTime(submission.decidedAt)}
                  {submission.decisionRemarks && <span className="mt-1 block whitespace-pre-line text-xs text-gray-600">{submission.decisionRemarks}</span>}
                </Detail>
              )}
            </dl>

            {(canAssign || reviewers.length > 0) && (
              <div className="mt-4 border-t border-gray-100 pt-4">
                <label htmlFor="reviewer" className="mb-1 block text-xs font-medium text-gray-500">
                  Reviewer
                </label>
                {canAssign ? (
                  <div className="flex gap-2">
                    <select
                      id="reviewer"
                      value={reviewerId}
                      onChange={(event) => setReviewerId(event.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                    >
                      <option value="">Unassigned</option>
                      {reviewers.map((reviewer) => (
                        <option key={reviewer.id} value={reviewer.id}>{reviewer.name}</option>
                      ))}
                    </select>
                    <BusyButton
                      className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                      busy={busy === 'assign'}
                      busyLabel="Saving…"
                      disabled={busy !== null || reviewerId === (submission.reviewerId ?? '')}
                      onClick={() => void post('/assign', { reviewerId: reviewerId || null }, 'assign', 'Reviewer updated.')}
                    >
                      <UserCheck className="h-4 w-4" /> Assign
                    </BusyButton>
                  </div>
                ) : (
                  <p className="text-sm text-gray-900">{reviewers.find((reviewer) => reviewer.id === submission.reviewerId)?.name ?? 'Unassigned'}</p>
                )}
              </div>
            )}

            {canCancel && (
              <button
                type="button"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-red-600 hover:text-red-700"
                onClick={() => {
                  setCancelReason('')
                  setConfirmCancel(true)
                }}
              >
                <Ban className="h-4 w-4" /> Cancel this request
              </button>
            )}
          </section>

          {revisions.length > 0 && (
            <section className="rounded-xl border border-gray-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-gray-900">Revisions</h3>
              <ol className="space-y-3">
                {revisions.map((item) => (
                  <li key={item.revision} className="text-sm">
                    <p className="font-medium text-gray-800">
                      Revision {item.revision}
                      {item.revision === submission.revision && <span className="ml-1.5 text-xs font-normal text-gray-400">current</span>}
                    </p>
                    <p className="text-xs text-gray-500">
                      {formatPHTDateTime(item.submittedAt)}
                      {item.submittedBy ? ` · ${item.submittedBy}` : ''}
                    </p>
                    {item.changed && (
                      <p className="mt-0.5 text-xs text-gray-600">
                        {item.changed.length ? `Changed: ${item.changed.slice(0, 8).join(', ')}${item.changed.length > 8 ? ` and ${item.changed.length - 8} more` : ''}` : 'No answers changed'}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-gray-900">History</h3>
            {events.length === 0 ? (
              <p className="text-sm text-gray-400">No activity yet.</p>
            ) : (
              <ol className="space-y-3">
                {events.map((event) => (
                  <li key={event.id} className="text-sm">
                    <p className="text-gray-800">
                      <span className="font-medium">{EVENT_LABELS[event.type] ?? event.type}</span>
                      {event.by ? ` · ${event.by}` : ''}
                      {event.role ? <span className="text-xs text-gray-400"> ({event.role})</span> : null}
                    </p>
                    {event.remarks && <p className="mt-0.5 whitespace-pre-line text-xs text-gray-600">{event.remarks}</p>}
                    <p className="text-xs text-gray-400">
                      {formatPHTDateTime(event.at)}
                      {event.revision > 0 ? ` · revision ${event.revision}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmCancel}
        title="Cancel form request"
        message={
          <div className="space-y-3">
            <p>The tenant will no longer be asked for this form and will be notified.</p>
            <textarea
              rows={3}
              maxLength={2000}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              aria-label="Reason (optional)"
              placeholder="Reason (optional)"
              className="w-full resize-y rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
        }
        confirmLabel="Cancel request"
        busyLabel="Cancelling…"
        cancelLabel="Keep"
        danger
        busy={busy === 'cancel'}
        onConfirm={async () => {
          const ok = await post('/cancel', { reason: cancelReason.trim() }, 'cancel', 'The request was cancelled.')
          if (ok) setConfirmCancel(false)
        }}
        onCancel={() => setConfirmCancel(false)}
      />
    </div>
  )
}
