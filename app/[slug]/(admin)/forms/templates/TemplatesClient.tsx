'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ChevronRight, FilePlus2, Lock } from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import BusyButton from '@/components/ui/BusyButton'
import Modal from '@/components/ui/Modal'
import { cn } from '@/lib/utils'

export interface TemplateListRow {
  id: string
  name: string
  description: string | null
  kind: 'builtin' | 'custom'
  enabled: boolean
  tenantCanStart: boolean
  audience: string
  version: number | null
  unpublished: boolean
  archived: boolean
  submissions: number
  pending: number
}

const PRIMARY = 'rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800'

function TemplateTable({ slug, rows }: { slug: string; rows: TemplateListRow[] }) {
  const router = useProgressRouter()
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100 bg-gray-50 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
            <th className="px-5 py-3">Form</th>
            <th className="px-5 py-3">Status</th>
            <th className="px-5 py-3">Who can use it</th>
            <th className="px-5 py-3">Version</th>
            <th className="px-5 py-3">Forms</th>
            <th className="px-5 py-3"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((row) => {
            const href = `/${slug}/forms/templates/${row.id}`
            return (
              <tr key={row.id} className="group cursor-pointer transition-colors hover:bg-gray-50" onClick={() => router.push(href)}>
                <td className="px-5 py-3">
                  <div className="flex items-center gap-2">
                    <Link href={href} className="font-medium text-gray-900 group-hover:text-green-700" onClick={(event) => event.stopPropagation()}>
                      {row.name}
                    </Link>
                    {row.kind === 'builtin' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                        <Lock className="h-3 w-3" aria-hidden="true" /> Built-in
                      </span>
                    )}
                  </div>
                  {row.description && <p className="mt-0.5 line-clamp-1 text-xs text-gray-500">{row.description}</p>}
                </td>
                <td className="px-5 py-3">
                  <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', row.archived ? 'bg-gray-100 text-gray-500' : row.enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600')}>
                    {row.archived ? 'Archived' : row.enabled ? 'On' : 'Off'}
                  </span>
                  {row.unpublished && !row.archived && <p className="mt-1 text-xs text-amber-700">Unpublished changes</p>}
                </td>
                <td className="px-5 py-3 text-xs text-gray-600">
                  {row.audience}
                  <span className="block text-gray-400">{row.tenantCanStart ? 'Tenants can start it' : 'Only when requested'}</span>
                </td>
                <td className="px-5 py-3 text-gray-600">{row.version ? `v${row.version}` : <span className="text-xs text-gray-400">Not published</span>}</td>
                <td className="px-5 py-3 text-xs text-gray-600">
                  {row.submissions}
                  {row.pending > 0 && <span className="ml-1.5 rounded-full bg-sky-100 px-1.5 py-0.5 font-medium text-sky-800">{row.pending} pending</span>}
                </td>
                <td className="px-5 py-3 text-right">
                  <ChevronRight className="ml-auto h-4 w-4 text-gray-300 group-hover:text-gray-500" aria-hidden="true" />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Form templates list with "New custom form" (D38). */
export default function TemplatesClient({ slug, rows }: { slug: string; rows: TemplateListRow[] }) {
  const router = useProgressRouter()
  const formId = useId()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'document' | 'fields'>('document')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = rows.filter((row) => !row.archived)
  const archived = rows.filter((row) => row.archived)

  async function create(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const res = await fetch(`/api/properties/${encodeURIComponent(slug)}/forms/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, kind }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setBusy(false)
      setError(data.error ?? 'The form could not be created.')
      return
    }
    // A document form opens straight in its editor; a field list on its template page
    router.push(`/${slug}/forms/templates/${data.template.id}${kind === 'document' ? '/document' : ''}`)
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/forms`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Form Submissions
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-900">Form templates</h2>
            <p className="mt-0.5 text-sm text-gray-500">The forms tenants fill in. Built-in forms keep their printed layout; custom forms print in a standard layout.</p>
          </div>
          <button
            type="button"
            className={cn(PRIMARY, 'inline-flex items-center gap-1.5 self-start')}
            onClick={() => {
              setName('')
              setError(null)
              setCreating(true)
            }}
          >
            <FilePlus2 className="h-4 w-4" /> New custom form
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <TemplateTable slug={slug} rows={active} />
      </div>

      {archived.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-700">Archived</h3>
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
            <TemplateTable slug={slug} rows={archived} />
          </div>
        </section>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        dismissible={!busy}
        size="sm"
        title="New custom form"
        description="The form starts as a draft. Write it, publish it, then turn it on."
        footer={
          <>
            <button type="button" className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setCreating(false)} disabled={busy}>
              Cancel
            </button>
            <BusyButton type="submit" form={formId} busy={busy} busyLabel="Creating…" className={PRIMARY}>
              Create
            </BusyButton>
          </>
        }
      >
        <form id={formId} onSubmit={create} className="space-y-3">
          {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
          <div>
            <label htmlFor={`${formId}-name`} className="mb-1 block text-sm font-medium text-gray-700">
              Form name
            </label>
            <input
              id={`${formId}-name`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              required
              autoFocus
              placeholder="e.g. Move-in / Move-out Request"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium text-gray-700">Start with</legend>
            {([
              ['document', 'A document', 'Write it like a Word document — headings, rules, tables — and put fields where the answers go.'],
              ['fields', 'A list of fields', 'Questions one under the other, printed in a standard layout.'],
            ] as const).map(([value, title, hint]) => (
              <label key={value} className={cn('flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm', kind === value ? 'border-green-600 bg-green-50' : 'border-gray-200')}>
                <input type="radio" name={`${formId}-kind`} className="mt-0.5 text-green-600 focus:ring-green-500" checked={kind === value} onChange={() => setKind(value)} />
                <span>
                  <span className="font-medium text-gray-900">{title}</span>
                  <span className="block text-xs text-gray-500">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </form>
      </Modal>
    </div>
  )
}
