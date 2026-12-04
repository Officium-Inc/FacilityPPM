'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { ClipboardList, Eye, EyeOff, Send } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import BusyButton from '@/components/ui/BusyButton'
import Modal from '@/components/ui/Modal'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type FormStatus } from '@/lib/forms/status'
import { phtInputToIso } from '@/lib/time'
import { cn, formatPHTDateTime } from '@/lib/utils'

export interface WorkOrderFormItem {
  id: string
  name: string
  status: FormStatus
  controlNo: string | null
  dueAt: string | null
  overdue: boolean
  unseen: boolean
  seenAt: string | null
}

interface Props {
  slug: string
  workOrderId: string
  forms: WorkOrderFormItem[]
  /** Enabled, published templates the member can ask for (empty when they cannot request). */
  templates: Array<{ id: string; name: string; description: string | null }>
  reviewers: Array<{ id: string; name: string }>
  canRequest: boolean
  /** Why requesting is not possible (no company, closed work order); shown instead of the button. */
  requestBlocked: string | null
}

const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500'
const PRIMARY = 'inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800'

/** Forms requested from the tenant on a work order (D38), with "Request forms". */
export default function WorkOrderFormsPanel({ slug, workOrderId, forms, templates, reviewers, canRequest, requestBlocked }: Props) {
  const router = useProgressRouter()
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [instructions, setInstructions] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [reviewerId, setReviewerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (selected.length === 0) {
      setError('Choose at least one form.')
      return
    }
    const due = dueAt ? phtInputToIso(dueAt) : null
    if (dueAt && !due) {
      setError('Enter a valid deadline.')
      return
    }
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/work-orders/${workOrderId}/form-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateIds: selected, instructions, dueAt: due, reviewerId: reviewerId || null }),
    })
    const data = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) {
      setError(data.error ?? 'The forms could not be requested.')
      return
    }
    setOpen(false)
    router.refresh()
  }

  return (
    <section aria-labelledby="work-order-forms-title" className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="work-order-forms-title" className="text-sm font-semibold text-gray-900">
          Tenant forms {forms.length > 0 && <span className="font-normal text-gray-500">({forms.length})</span>}
        </h2>
        {forms.length > 0 && (
          <Link href={`/${slug}/forms?wo=${workOrderId}`} className="text-xs font-medium text-green-700 hover:underline">
            View all
          </Link>
        )}
      </div>

      {forms.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">No forms requested yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {forms.map((form) => (
            <li key={form.id}>
              <Link href={`/${slug}/forms/${form.id}`} className="block rounded-lg border border-gray-100 px-3 py-2 hover:border-green-600">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 text-sm font-medium text-gray-900">{form.name}</span>
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', FORM_STATUS_STYLES[form.status])}>{FORM_STATUS_LABELS[form.status]}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-500">
                  {form.controlNo && <span>No. {form.controlNo}</span>}
                  {form.dueAt && (
                    <span className={form.overdue ? 'font-medium text-red-700' : undefined}>
                      {form.overdue ? 'Overdue · ' : 'Due '}
                      {formatPHTDateTime(form.dueAt)}
                    </span>
                  )}
                  {form.status === 'pending' && (
                    <span className="inline-flex items-center gap-1">
                      {form.unseen ? <EyeOff className="h-3 w-3" aria-hidden="true" /> : <Eye className="h-3 w-3" aria-hidden="true" />}
                      {form.unseen ? 'Not yet seen' : 'Seen'}
                    </span>
                  )}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {canRequest ? (
        templates.length > 0 ? (
          <button
            type="button"
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            onClick={() => {
              setSelected([])
              setInstructions('')
              setDueAt('')
              setReviewerId('')
              setError(null)
              setOpen(true)
            }}
          >
            <ClipboardList className="h-4 w-4" /> Request forms
          </button>
        ) : (
          <p className="mt-3 text-xs text-gray-500">No forms are turned on. An administrator can turn them on in Form templates.</p>
        )
      ) : requestBlocked ? (
        <p className="mt-3 text-xs text-gray-500">{requestBlocked}</p>
      ) : null}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        dismissible={!busy}
        size="md"
        title="Request forms from the tenant"
        description="The tenant company is notified and fills in the forms in the Tenant Portal."
        footer={
          <>
            <button type="button" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </button>
            <BusyButton type="submit" form={formId} busy={busy} busyLabel="Sending…" className={PRIMARY}>
              <Send className="h-4 w-4" /> Request {selected.length > 1 ? `${selected.length} forms` : 'form'}
            </BusyButton>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className="space-y-4">
          {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <fieldset>
            <legend className="mb-1 block text-sm font-medium text-gray-700">Forms</legend>
            <div className="space-y-1.5">
              {templates.map((template) => (
                <label key={template.id} className={cn('flex items-start gap-2 rounded-lg border px-3 py-2 text-sm', selected.includes(template.id) ? 'border-green-600 bg-green-50' : 'border-gray-200')}>
                  <input
                    type="checkbox"
                    className="mt-0.5 rounded border-gray-300 text-green-600 focus:ring-green-500"
                    checked={selected.includes(template.id)}
                    onChange={(event) => setSelected(event.target.checked ? [...selected, template.id] : selected.filter((id) => id !== template.id))}
                  />
                  <span>
                    <span className="font-medium text-gray-900">{template.name}</span>
                    {template.description && <span className="block text-xs text-gray-500">{template.description}</span>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor={`${formId}-instructions`} className="mb-1 block text-sm font-medium text-gray-700">
              Instructions <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <textarea id={`${formId}-instructions`} rows={3} maxLength={2000} className={cn(INPUT, 'resize-y')} value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="What the tenant should know when filling in the forms" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${formId}-due`} className="mb-1 block text-sm font-medium text-gray-700">
                Deadline <span className="font-normal text-gray-400">(PHT, optional)</span>
              </label>
              <input id={`${formId}-due`} type="datetime-local" className={INPUT} value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
            </div>
            <div>
              <label htmlFor={`${formId}-reviewer`} className="mb-1 block text-sm font-medium text-gray-700">Reviewer</label>
              <select id={`${formId}-reviewer`} className={INPUT} value={reviewerId} onChange={(event) => setReviewerId(event.target.value)}>
                <option value="">Form default (or me)</option>
                {reviewers.map((reviewer) => (
                  <option key={reviewer.id} value={reviewer.id}>{reviewer.name}</option>
                ))}
              </select>
            </div>
          </div>
        </form>
      </Modal>
    </section>
  )
}
