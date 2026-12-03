'use client'

import { useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, FileDown, ImagePlus, Save, Trash2 } from 'lucide-react'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import UploadProgress from '@/components/ui/UploadProgress'
import { uploadWithProgress } from '@/lib/progress/upload'
import { WorkOrderFormSheet } from '@/components/work-orders/WorkOrderFormView'
import {
  DEFAULT_REPORT_SUBTITLE,
  DEFAULT_REPORT_TITLE,
  REPORT_LOGO_MAX_BYTES,
  REPORT_LOGO_TYPES,
  REPORT_SECTION_KEYS,
  REPORT_SECTIONS,
  REPORT_SUBTITLE_MAX,
  REPORT_TERMS_MAX,
  REPORT_TITLE_MAX,
  resolveReportSettings,
  type ReportSection,
} from '@/lib/report-settings'
import { sampleWorkOrderForm, type FormLetterhead } from '@/lib/work-order-form-data'
import { DEFAULT_WORK_ORDER_TERMS } from '@/lib/work-order-terms'

interface FormState {
  title: string
  subtitle: string
  terms: string
  hiddenSections: ReportSection[]
}

interface Props {
  slug: string
  letterhead: FormLetterhead
  initial: FormState
  /** File-route URL of the current logo. */
  initialLogoUrl: string | null
  canEdit: boolean
  /** Migration 028 is not applied yet: the page shows the defaults and cannot save. */
  migrationPending: boolean
  /** The organization's settings page, for Org Admins of the property's organization. */
  orgProfileHref: string | null
}

const inputClass =
  'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-green-500 focus:outline-none focus:ring-2 focus:ring-green-500/20 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-500'

const secondaryButton =
  'inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50'

function sameForm(a: FormState, b: FormState) {
  return a.title === b.title && a.subtitle === b.subtitle && a.terms === b.terms && a.hiddenSections.join(',') === b.hiddenSections.join(',')
}

async function errorOf(res: Response, fallback: string) {
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  return data.error ?? fallback
}

export default function ReportSettingsClient({
  slug,
  letterhead,
  initial,
  initialLogoUrl,
  canEdit,
  migrationPending,
  orgProfileHref,
}: Props) {
  const editable = canEdit && !migrationPending
  const apiBase = `/api/properties/${encodeURIComponent(slug)}/report-settings`

  const [saved, setSaved] = useState<FormState>(initial)
  const [form, setForm] = useState<FormState>(initial)
  const [logoUrl, setLogoUrl] = useState<string | null>(initialLogoUrl)
  const [saving, setSaving] = useState(false)
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoProgress, setLogoProgress] = useState<number | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dirty = !sameForm(form, saved)

  const preview = useMemo(
    () =>
      sampleWorkOrderForm(
        letterhead,
        resolveReportSettings({
          report_logo_url: logoUrl,
          report_title: form.title,
          report_subtitle: form.subtitle,
          report_hidden_sections: form.hiddenSections,
          work_order_terms: form.terms,
        })
      ),
    [letterhead, logoUrl, form]
  )

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
    setNotice(null)
  }

  function setSectionShown(key: ReportSection, shown: boolean) {
    update(
      'hiddenSections',
      REPORT_SECTION_KEYS.filter((section) => (section === key ? !shown : form.hiddenSections.includes(section)))
    )
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    if (!editable || !dirty) return
    setError(null)
    setNotice(null)
    setSaving(true)
    try {
      const res = await fetch(apiBase, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) throw new Error(await errorOf(res, 'Could not save the report settings.'))
      setSaved(form)
      setNotice('Report settings saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the report settings.')
    } finally {
      setSaving(false)
    }
  }

  async function handleLogoFile(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    setError(null)
    setNotice(null)
    if (!REPORT_LOGO_TYPES.includes(file.type)) {
      setError('The logo must be a PNG, JPG or WebP image.')
      return
    }
    if (file.size > REPORT_LOGO_MAX_BYTES) {
      setError('The logo is too large. The maximum is 5 MB.')
      return
    }
    setLogoBusy(true)
    setLogoProgress(0)
    try {
      const body = new FormData()
      body.append('file', file)
      const res = await uploadWithProgress<{ logoUrl?: string | null; error?: string }>(`${apiBase}/logo`, body, {
        onProgress: setLogoProgress,
      })
      if (!res.ok) throw new Error(res.data?.error ?? 'Could not upload the logo.')
      setLogoUrl(res.data?.logoUrl ?? null)
      setNotice('Logo saved.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload the logo.')
    } finally {
      setLogoProgress(null)
      setLogoBusy(false)
    }
  }

  async function removeLogo() {
    setRemoveError(null)
    setLogoBusy(true)
    try {
      const res = await fetch(`${apiBase}/logo`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await errorOf(res, 'Could not remove the logo.'))
      setLogoUrl(null)
      setConfirmRemove(false)
      setNotice('Logo removed.')
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Could not remove the logo.')
    } finally {
      setLogoBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/${slug}/settings`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" />
          Settings
        </Link>
        <h2 className="mt-2 text-xl font-bold text-gray-900">Report Settings</h2>
        <p className="mt-0.5 text-sm text-gray-500">
          Choose what the service report (Work Order Request form) shows. Reports are generated when they are opened, so
          changes also apply to existing work orders.
        </p>
      </div>

      {migrationPending ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Report settings are not available yet: the database update 028_report_settings.sql has not been applied. The
          reports use the default layout until then.
        </div>
      ) : !canEdit ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
          Your role can view the report settings. Changing them needs the &ldquo;Edit property profile&rdquo; permission.
        </div>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
        <form onSubmit={handleSave} className="space-y-4">
          {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          {notice && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{notice}</div>}

          <Section
            title="Letterhead"
            description="From the Organization Profile. Blank fields there use this property's Company Profile, which also holds the fax."
          >
            <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
              <p className="break-words font-semibold text-[#1a3a57]">{letterhead.corporation}</p>
              <p className="mt-0.5 break-words text-xs text-gray-600">{letterhead.addressLine ?? 'No address set'}</p>
              <p className="break-words text-xs text-gray-600">{letterhead.contactLine ?? 'No phone or fax set'}</p>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
              {orgProfileHref && (
                <Link href={orgProfileHref} className="text-green-700 hover:underline">
                  Edit Organization Profile
                </Link>
              )}
              <Link href={`/${slug}/settings?tab=company`} className="text-green-700 hover:underline">
                Property Profile
              </Link>
            </div>
          </Section>

          <Section
            title="Logo"
            description="Shown beside the letterhead. PNG, JPG or WebP up to 5 MB; a PNG with a transparent background looks best. Saved as soon as you upload it."
          >
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex h-16 w-40 shrink-0 items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 p-1">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="Report logo" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-xs text-gray-400">No logo</span>
                )}
              </div>
              {editable && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => fileInput.current?.click()} disabled={logoBusy} className={secondaryButton}>
                    <ImagePlus className="h-4 w-4" />
                    {logoBusy ? 'Working...' : logoUrl ? 'Replace' : 'Upload'}
                  </button>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoveError(null)
                        setConfirmRemove(true)
                      }}
                      disabled={logoBusy}
                      className={`${secondaryButton} text-red-600 hover:bg-red-50`}
                    >
                      <Trash2 className="h-4 w-4" />
                      Remove
                    </button>
                  )}
                </div>
              )}
              {logoProgress !== null && <UploadProgress className="max-w-xs" label="Uploading logo" fraction={logoProgress} />}
              <input
                ref={fileInput}
                type="file"
                accept={REPORT_LOGO_TYPES.join(',')}
                className="hidden"
                onChange={(e) => handleLogoFile(e.target.files?.[0])}
              />
            </div>
          </Section>

          <Section title="Title and subtitle">
            <Field
              label="Title"
              htmlFor="report-title"
              hint={`Printed in the dark box at the top right. Leave blank for ${DEFAULT_REPORT_TITLE}.`}
              count={`${form.title.length}/${REPORT_TITLE_MAX}`}
            >
              <input
                id="report-title"
                type="text"
                value={form.title}
                onChange={(e) => update('title', e.target.value)}
                maxLength={REPORT_TITLE_MAX}
                placeholder={DEFAULT_REPORT_TITLE}
                disabled={!editable}
                className={inputClass}
              />
            </Field>
            <Field
              label="Subtitle"
              htmlFor="report-subtitle"
              hint="The line under the letterhead. Leave blank for the default."
              count={`${form.subtitle.length}/${REPORT_SUBTITLE_MAX}`}
            >
              <input
                id="report-subtitle"
                type="text"
                value={form.subtitle}
                onChange={(e) => update('subtitle', e.target.value)}
                maxLength={REPORT_SUBTITLE_MAX}
                placeholder={DEFAULT_REPORT_SUBTITLE}
                disabled={!editable}
                className={inputClass}
              />
            </Field>
          </Section>

          <Section title="Sections" description="Request details and approvals are always printed.">
            <div className="-mx-2 space-y-1">
              {REPORT_SECTIONS.map((section) => (
                <label
                  key={section.key}
                  className={`flex items-start gap-3 rounded-lg px-2 py-2 ${editable ? 'cursor-pointer hover:bg-gray-50' : 'cursor-not-allowed'}`}
                >
                  <input
                    type="checkbox"
                    checked={!form.hiddenSections.includes(section.key)}
                    onChange={(e) => setSectionShown(section.key, e.target.checked)}
                    disabled={!editable}
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900">{section.label}</span>
                    <span className="block text-xs text-gray-500">{section.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </Section>

          <Section
            title="Terms and conditions"
            action={
              editable && form.terms !== DEFAULT_WORK_ORDER_TERMS ? (
                <button
                  type="button"
                  onClick={() => update('terms', DEFAULT_WORK_ORDER_TERMS)}
                  className="shrink-0 text-xs font-medium text-green-700 hover:underline"
                >
                  Use default text
                </button>
              ) : null
            }
          >
            <Field
              label="Terms text"
              htmlFor="report-terms"
              hint={
                form.hiddenSections.includes('terms')
                  ? 'The terms section is hidden, so this text is not printed.'
                  : 'Leave blank to use the default text.'
              }
              count={`${form.terms.length}/${REPORT_TERMS_MAX}`}
            >
              <textarea
                id="report-terms"
                value={form.terms}
                onChange={(e) => update('terms', e.target.value)}
                rows={7}
                maxLength={REPORT_TERMS_MAX}
                placeholder={DEFAULT_WORK_ORDER_TERMS}
                disabled={!editable}
                className={inputClass}
              />
            </Field>
          </Section>

          {editable && (
            <div className="sticky bottom-0 z-10 flex items-center justify-end gap-2 rounded-xl border border-gray-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
              {dirty && <span className="mr-auto text-xs font-medium text-amber-700">Unsaved changes</span>}
              <button
                type="button"
                onClick={() => {
                  setForm(saved)
                  setError(null)
                }}
                disabled={!dirty || saving}
                className={secondaryButton}
              >
                Discard
              </button>
              <button
                type="submit"
                disabled={!dirty || saving}
                className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          )}
        </form>

        <aside className="xl:sticky xl:top-4">
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">Preview</h3>
                <p className="mt-0.5 text-xs text-gray-500">
                  Sample data.{' '}
                  {dirty ? 'Save your changes to see them in the PDF.' : 'The PDF uses the saved settings.'}
                </p>
              </div>
              <a href={`${apiBase}/preview`} target="_blank" rel="noopener noreferrer" className={secondaryButton}>
                <FileDown className="h-4 w-4" />
                PDF preview
              </a>
            </div>
            <div className="xl:max-h-[calc(100dvh-10rem)] xl:overflow-y-auto">
              <WorkOrderFormSheet data={preview} />
            </div>
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmRemove}
        title="Remove the logo?"
        message="Service reports of this property will be printed without a logo."
        confirmLabel="Remove logo"
        busyLabel="Removing..."
        danger
        busy={logoBusy}
        error={removeError}
        onConfirm={removeLogo}
        onCancel={() => {
          if (!logoBusy) setConfirmRemove(false)
        }}
      />
    </div>
  )
}

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-gray-500">{description}</p>}
        </div>
        {action}
      </div>
      <div className="space-y-4 p-5">{children}</div>
    </section>
  )
}

function Field({
  label,
  htmlFor,
  hint,
  count,
  children,
}: {
  label: string
  htmlFor: string
  hint: string
  count: string
  children: ReactNode
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-gray-700">
        {label}
      </label>
      {children}
      <div className="mt-1 flex justify-between gap-3 text-xs text-gray-400">
        <span>{hint}</span>
        <span className="shrink-0 tabular-nums">{count}</span>
      </div>
    </div>
  )
}
