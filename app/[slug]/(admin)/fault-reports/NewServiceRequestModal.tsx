'use client'

import { useId, useState } from 'react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import { AlertTriangle, Plus } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import { cn } from '@/lib/utils'
import { PRIORITY_OPTIONS, priorityOptionLabel } from '@/lib/priority'

const URGENCY_OPTIONS = [...PRIORITY_OPTIONS].reverse().map((option) => ({
  value: option.value,
  label: priorityOptionLabel(option),
}))

const EMPTY_FORM = {
  faultDescription: '',
  locationNotes: '',
  reportedByName: '',
  reportedByContact: '',
  urgency: 'medium',
  type: 'reactive',
  companyId: '',
  floorId: '',
}

const INPUT = 'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-green-500'

export interface OnBehalfCompany {
  id: string
  name: string
  floors: Array<{ id: string; label: string }>
}

interface Props {
  slug: string
  /** Active tenant companies with their current floors; reports for a company show in its Tenant Portal. */
  companies?: OnBehalfCompany[]
  triggerLabel?: string
  variant?: 'primary' | 'link'
}

export default function NewServiceRequestModal({
  slug,
  companies = [],
  triggerLabel = 'New Service Report',
  variant = 'primary',
}: Props) {
  const router = useProgressRouter()
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const companyFloors = companies.find((company) => company.id === form.companyId)?.floors ?? []

  function set(key: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      setForm((value) => ({ ...value, [key]: e.target.value }))
    }
  }

  function selectCompany(companyId: string) {
    const floors = companies.find((company) => company.id === companyId)?.floors ?? []
    setForm((value) => ({ ...value, companyId, floorId: floors.length === 1 ? floors[0].id : '' }))
  }

  function openModal() {
    setForm(EMPTY_FORM)
    setError(null)
    setOpen(true)
  }

  function close() {
    if (loading) return
    setOpen(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()

    if (!form.faultDescription.trim() || !form.reportedByName.trim()) {
      setError('Description and reported-by name are required.')
      return
    }

    setLoading(true)
    setError(null)

    const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/fault-reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...form,
        priority: form.urgency,
        companyId: form.companyId || undefined,
        floorId: form.floorId || undefined,
      }),
    })

    const data = await res.json()
    if (!res.ok) {
      setError(data.error ?? 'Failed to submit service report.')
      setLoading(false)
      return
    }

    setOpen(false)
    router.push(`/${slug}/work-orders/${data.workOrderId}`)
    router.refresh()
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className={cn(
          'inline-flex items-center gap-2 text-sm font-medium transition-colors',
          variant === 'primary'
            ? 'rounded-lg bg-green-700 px-4 py-2 text-white hover:bg-green-800'
            : 'text-green-700 hover:underline'
        )}
      >
        <Plus className="h-4 w-4" />
        {triggerLabel}
      </button>

      <Modal
        open={open}
        onClose={close}
        dismissible={!(loading)}
        size="lg"
        title="New Service Report"
        description="Submit a report to start the maintenance workflow."
        footer={
          <>
            <button
              type="button"
              onClick={close}
              disabled={loading}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form={formId}
              disabled={loading}
              className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800 disabled:opacity-50"
            >
              {loading ? 'Submitting...' : 'Submit Service Report'}
            </button>
          </>
        }
      >
            <form id={formId} onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}

              <Field label="Description" required>
                <textarea
                  value={form.faultDescription}
                  onChange={set('faultDescription')}
                  placeholder="Describe what is broken, where it is, and how severe the problem is..."
                  rows={4}
                  required
                  className={`${INPUT} resize-none`}
                />
              </Field>

              {companies.length > 0 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Tenant company" hint="shown in the company's Tenant Portal">
                    <select value={form.companyId} onChange={(e) => selectCompany(e.target.value)} className={INPUT}>
                      <option value="">No company (staff only)</option>
                      {companies.map((company) => (
                        <option key={company.id} value={company.id}>{company.name}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Floor">
                    <select
                      value={form.floorId}
                      onChange={set('floorId')}
                      disabled={!form.companyId || companyFloors.length === 0}
                      required={companyFloors.length > 1}
                      className={INPUT}
                    >
                      <option value="">{form.companyId && companyFloors.length === 0 ? 'Company has no floor' : 'Select floor'}</option>
                      {companyFloors.map((floor) => (
                        <option key={floor.id} value={floor.id}>{floor.label}</option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}

              <Field label="Location / Unit" hint="Site, building, floor, or unit number">
                <input
                  type="text"
                  value={form.locationNotes}
                  onChange={set('locationNotes')}
                  placeholder="e.g. Tower A, Floor 12, Unit 1205"
                  className={INPUT}
                />
              </Field>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Reported By" required>
                  <input
                    type="text"
                    value={form.reportedByName}
                    onChange={set('reportedByName')}
                    placeholder="Full name"
                    required
                    className={INPUT}
                  />
                </Field>
                <Field label="Contact Number / Email">
                  <input
                    type="text"
                    value={form.reportedByContact}
                    onChange={set('reportedByContact')}
                    placeholder="Phone or email"
                    className={INPUT}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Priority">
                  <select value={form.urgency} onChange={set('urgency')} className={INPUT}>
                    {URGENCY_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Type">
                  <select value={form.type} onChange={set('type')} className={INPUT}>
                    <option value="reactive">Reactive</option>
                    <option value="ppm">PPM</option>
                    <option value="statutory">Statutory</option>
                    <option value="project">Project</option>
                  </select>
                </Field>
              </div>

            </form>
      </Modal>
    </>
  )
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string
  required?: boolean
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium text-gray-700">
        {label} {required && <span className="text-red-500">*</span>}
        {hint && <span className="ml-1 font-normal text-gray-400">({hint})</span>}
      </label>
      {children}
    </div>
  )
}
