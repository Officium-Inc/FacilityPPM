'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  ClipboardList,
  FileSignature,
  History,
  Layers,
  Link2,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useProgressRouter } from '@/components/progress/useProgressRouter'
import Modal from '@/components/ui/Modal'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import BusyButton from '@/components/ui/BusyButton'
import StatusBadge from '@/components/work-orders/StatusBadge'
import CompanyProfileFields, { ContactFields, type ProfileFormValues } from '@/components/companies/CompanyProfileFields'
import { CompanyDetailsList, ContactCard, PrimaryContact, SetupStatusBadge } from '@/components/companies/CompanyProfileView'
import {
  CONTACT_KIND_LABELS,
  MAX_CONTACTS,
  emptyContactInput,
  toContactInput,
  toProfileInput,
  type CompanyContact,
  type ContactInput,
  type ContactKind,
} from '@/lib/company-profile'
import type { TenantCompany, WorkOrderStatus } from '@/types'
import { FORM_STATUS_LABELS, FORM_STATUS_STYLES, type FormStatus } from '@/lib/forms/status'
import { cn } from '@/lib/utils'

export interface CompanyOccupancy {
  id: string
  /** The leased unit with its floor ("12F · 12A"). */
  floor: string
  from: string
  /** Null while the lease is current. */
  to: string | null
}

export interface CompanyMember {
  id: string
  name: string
  email: string
  phone: string | null
  role: string
  isActive: boolean
}

export interface CompanyRequest {
  id: string
  number: string
  status: WorkOrderStatus
  type: string
  floor: string | null
  description: string | null
  created: string
}

export interface CompanyForm {
  id: string
  name: string
  status: FormStatus
  controlNo: string | null
  date: string
  overdue: boolean
}

export interface CompanyActivity {
  id: string
  text: string
  by: string | null
  at: string
}

interface Props {
  slug: string
  propertyName: string
  company: TenantCompany
  contacts: CompanyContact[]
  setup: { complete: boolean; missing: string[]; completedAt: string | null }
  occupancies: CompanyOccupancy[]
  members: CompanyMember[]
  linkable: CompanyMember[]
  /** Null when the viewer cannot see work requests. */
  activeRequests: CompanyRequest[] | null
  /** Null without audit.view. */
  activity: CompanyActivity[] | null
  /** Recent tenant forms (D38); null without forms.view. */
  forms: CompanyForm[] | null
  canManage: boolean
  canInvite: boolean
}

interface PendingConfirm {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  run: () => Promise<unknown>
}

const PRIMARY = 'rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-green-800'
const SECONDARY =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50'
const ICON_BUTTON = 'rounded p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40'

function Card({ title, icon: Icon, actions, children, className }: {
  title: string
  icon: React.ElementType
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('rounded-xl border border-gray-200 bg-white', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-gray-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

export default function CompanyDetailClient({
  slug,
  propertyName,
  company,
  contacts,
  setup,
  occupancies,
  members,
  linkable,
  activeRequests,
  activity,
  forms,
  canManage,
  canInvite,
}: Props) {
  const router = useProgressRouter()
  const profileFormId = useId()
  const contactFormId = useId()
  const base = `/api/properties/${encodeURIComponent(slug)}/companies/${company.id}`

  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [editing, setEditing] = useState(false)
  const [profile, setProfile] = useState<ProfileFormValues>(() => toProfileInput(company))
  const [contactForm, setContactForm] = useState<ContactInput | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null)
  const [linkChoice, setLinkChoice] = useState('')

  const currentFloors = occupancies.filter((occupancy) => !occupancy.to)
  const pastFloors = occupancies.filter((occupancy) => occupancy.to)
  const byKind = (kind: ContactKind) => contacts.filter((contact) => contact.kind === kind)

  async function send(key: string, path: string, method: string, body?: unknown) {
    setBusy(key)
    try {
      const res = await fetch(path, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const data = await res.json().catch(() => ({}))
      return { ok: res.ok, data: data as Record<string, unknown> & { error?: string; setupCompleted?: boolean } }
    } catch {
      return { ok: false, data: { error: 'Network error. Try again.' } as Record<string, unknown> & { error?: string; setupCompleted?: boolean } }
    } finally {
      setBusy(null)
    }
  }

  function done(text: string, setupCompleted?: boolean) {
    setMessage({ type: 'success', text: setupCompleted ? `${text} The profile is now complete; its users will not be asked to set it up.` : text })
    router.refresh()
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault()
    setModalError(null)
    const result = await send('profile', base, 'PATCH', profile)
    if (!result.ok) return setModalError(result.data.error ?? 'The profile could not be saved.')
    setEditing(false)
    done('Company profile saved.', result.data.setupCompleted)
  }

  async function saveContact(event: React.FormEvent) {
    event.preventDefault()
    if (!contactForm) return
    setModalError(null)
    const { id, ...body } = contactForm
    const result = id
      ? await send('contact', `${base}/contacts/${id}`, 'PATCH', body)
      : await send('contact', `${base}/contacts`, 'POST', body)
    if (!result.ok) return setModalError(result.data.error ?? 'The contact could not be saved.')
    setContactForm(null)
    done(id ? 'Contact updated.' : 'Contact added.', result.data.setupCompleted)
  }

  function confirmAction(action: PendingConfirm) {
    setMessage(null)
    setPendingConfirm(action)
  }

  async function runConfirmed() {
    const action = pendingConfirm
    if (!action) return
    await action.run()
    setPendingConfirm(null)
  }

  async function simple(key: string, path: string, method: string, body: unknown, success: string) {
    const result = await send(key, path, method, body)
    if (!result.ok) {
      setMessage({ type: 'error', text: result.data.error ?? 'Something went wrong.' })
      return false
    }
    done(success)
    return true
  }

  const contactSection = (kind: ContactKind, heading: string, empty: string) => {
    const list = byKind(kind)
    return (
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-gray-500">{heading}</h4>
          {canManage && list.length < MAX_CONTACTS[kind] && (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-medium text-green-700 hover:text-green-800"
              onClick={() => {
                setModalError(null)
                setContactForm(emptyContactInput(kind))
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <p className="text-sm text-gray-500">{empty}</p>
        ) : (
          <ul className="space-y-2">
            {list.map((contact) => (
              <ContactCard
                key={contact.id}
                contact={contact}
                actions={
                  canManage && (
                    <>
                      <button
                        type="button"
                        className={ICON_BUTTON}
                        title="Edit contact"
                        onClick={() => {
                          setModalError(null)
                          setContactForm(toContactInput(contact))
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        className={cn(ICON_BUTTON, 'hover:text-red-600')}
                        title="Remove contact"
                        onClick={() =>
                          confirmAction({
                            title: 'Remove contact',
                            message: `Remove ${contact.full_name} from ${company.name}'s contacts?`,
                            confirmLabel: 'Remove',
                            danger: true,
                            run: () => simple(`remove-${contact.id}`, `${base}/contacts/${contact.id}`, 'DELETE', undefined, 'Contact removed.'),
                          })
                        }
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )
                }
              />
            ))}
          </ul>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href={`/${slug}/companies`} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 hover:text-green-700">
          <ArrowLeft className="h-4 w-4" /> Tenant Companies
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-gray-900">{company.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium', company.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500')}>
                {company.is_active ? 'Active' : 'Inactive'}
              </span>
              <SetupStatusBadge complete={setup.complete} />
              {company.legal_name && <span className="text-sm text-gray-500">{company.legal_name}</span>}
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={SECONDARY}
                onClick={() => {
                  setModalError(null)
                  setProfile(toProfileInput(company))
                  setEditing(true)
                }}
              >
                <Pencil className="h-4 w-4" /> Edit profile
              </button>
              <BusyButton
                className={SECONDARY}
                busy={busy === 'active'}
                onClick={() => {
                  const toggle = () => simple('active', base, 'PATCH', { isActive: !company.is_active }, company.is_active ? 'Company deactivated.' : 'Company reactivated.')
                  if (!company.is_active) return void toggle()
                  confirmAction({
                    title: 'Deactivate company',
                    message: `Deactivate ${company.name}? Its leases end (its units become vacant) and its users lose access to requests until it is reactivated.`,
                    confirmLabel: 'Deactivate',
                    danger: true,
                    run: toggle,
                  })
                }}
              >
                {company.is_active ? 'Deactivate' : 'Reactivate'}
              </BusyButton>
            </div>
          )}
        </div>
      </div>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={cn('rounded-lg border px-4 py-2 text-sm', message.type === 'success' ? 'border-green-200 bg-green-50 text-green-700' : 'border-red-200 bg-red-50 text-red-700')}
        >
          {message.text}
        </div>
      )}

      {!setup.complete ? (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <div>
            <p className="font-medium">The company profile is not complete yet.</p>
            <p className="mt-0.5 text-amber-800">
              Its users must complete it the next time they sign in to the Tenant Portal
              {canManage ? ', or you can fill it in yourself' : ''}. Missing: {setup.missing.join(', ')}.
            </p>
          </div>
        </div>
      ) : setup.completedAt ? (
        <p className="text-xs text-gray-500">Profile completed on {setup.completedAt}.</p>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card title="Company information" icon={Building2}>
            <CompanyDetailsList company={company} />
          </Card>

          <Card title="Contacts" icon={Users}>
            <div className="space-y-6">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">Primary contact</h4>
                <PrimaryContact company={company} />
              </div>
              {contactSection('representative', 'Authorized representatives', 'No authorized representative yet.')}
              {contactSection('emergency', 'Emergency contacts', 'No emergency contact yet.')}
            </div>
          </Card>

          {activeRequests && (
            <Card
              title="Active service requests & work orders"
              icon={ClipboardList}
              actions={
                <Link href={`/${slug}/work-orders?company=${company.id}`} className="text-xs font-medium text-green-700 hover:underline">
                  View all
                </Link>
              }
            >
              {activeRequests.length === 0 ? (
                <p className="text-sm text-gray-500">No open requests for this company.</p>
              ) : (
                <ul className="-my-2 divide-y divide-gray-100">
                  {activeRequests.map((request) => (
                    <li key={request.id}>
                      <Link href={`/${slug}/work-orders/${request.id}`} className="flex flex-col gap-1 py-2.5 hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-green-700">{request.number}</p>
                          <p className="truncate text-xs text-gray-500">
                            {[request.floor, request.description].filter(Boolean).join(' · ') || <span className="capitalize">{request.type}</span>}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <span className="text-xs text-gray-400">{request.created}</span>
                          <StatusBadge status={request.status} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {forms && (
            <Card
              title="Forms"
              icon={FileSignature}
              actions={
                <Link href={`/${slug}/forms?company=${company.id}`} className="text-xs font-medium text-green-700 hover:underline">
                  View all
                </Link>
              }
            >
              {forms.length === 0 ? (
                <p className="text-sm text-gray-500">No forms submitted or requested yet.</p>
              ) : (
                <ul className="-my-2 divide-y divide-gray-100">
                  {forms.map((form) => (
                    <li key={form.id}>
                      <Link href={`/${slug}/forms/${form.id}`} className="flex flex-col gap-1 py-2.5 hover:bg-gray-50 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900">{form.name}</p>
                          <p className="text-xs text-gray-500">{[form.controlNo ? `No. ${form.controlNo}` : null, form.date].filter(Boolean).join(' · ')}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {form.overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Overdue</span>}
                          <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', FORM_STATUS_STYLES[form.status])}>{FORM_STATUS_LABELS[form.status]}</span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {activity && (
            <Card title="Activity" icon={History}>
              {activity.length === 0 ? (
                <p className="text-sm text-gray-500">No changes recorded yet.</p>
              ) : (
                <ol className="space-y-3">
                  {activity.map((entry) => (
                    <li key={entry.id} className="text-sm">
                      <p className="text-gray-800">{entry.text}</p>
                      <p className="text-xs text-gray-500">{[entry.by, entry.at].filter(Boolean).join(' · ')}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card title="Location" icon={Layers}>
            <p className="text-xs font-medium text-gray-500">Property</p>
            <p className="text-sm text-gray-900">{propertyName}</p>
            <p className="mt-4 text-xs font-medium text-gray-500">Leased units</p>
            {currentFloors.length === 0 ? (
              <p className="text-sm text-gray-500">No unit leased. Lease one in Floors &amp; Units.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {currentFloors.map((occupancy) => (
                  <li key={occupancy.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-gray-900">{occupancy.floor}</span>
                    <span className="text-xs text-gray-500">since {occupancy.from}</span>
                  </li>
                ))}
              </ul>
            )}
            {pastFloors.length > 0 && (
              <>
                <p className="mt-4 text-xs font-medium text-gray-500">Earlier leases</p>
                <ul className="mt-1 space-y-1">
                  {pastFloors.map((occupancy) => (
                    <li key={occupancy.id} className="flex items-center justify-between gap-2 text-sm text-gray-600">
                      <span>{occupancy.floor}</span>
                      <span className="text-xs text-gray-400">{occupancy.from} – {occupancy.to}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Card
            title="Tenant users"
            icon={Users}
            actions={
              canInvite && company.is_active ? (
                <Link href={`/${slug}/settings?tab=members&inviteCompany=${company.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-green-700 hover:underline">
                  <UserPlus className="h-3.5 w-3.5" /> Invite
                </Link>
              ) : undefined
            }
          >
            {members.length === 0 ? (
              <p className="text-sm text-gray-500">No users are linked to this company yet.</p>
            ) : (
              <ul className="-my-2 divide-y divide-gray-100">
                {members.map((member) => (
                  <li key={member.id} className="flex items-start justify-between gap-2 py-2.5">
                    <div className={cn('min-w-0 text-sm', !member.isActive && 'text-gray-400')}>
                      <p className="font-medium text-gray-900">{member.name}</p>
                      <p className="break-all text-xs text-gray-500">{member.email}</p>
                      <p className="text-xs text-gray-400">{member.role}{member.isActive ? '' : ' · inactive'}</p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        className={cn(ICON_BUTTON, 'hover:text-red-600')}
                        title="Unlink from company"
                        onClick={() =>
                          confirmAction({
                            title: 'Unlink user',
                            message: `Unlink ${member.name} from ${company.name}? They lose access to the company's requests until they are linked again.`,
                            confirmLabel: 'Unlink',
                            danger: true,
                            run: () => simple(`unlink-${member.id}`, `${base}/members`, 'DELETE', { engineerId: member.id }, `${member.name} unlinked.`),
                          })
                        }
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canManage && company.is_active && linkable.length > 0 && (
              <div className="mt-4 flex items-center gap-2 border-t border-gray-100 pt-4">
                <select
                  className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                  value={linkChoice}
                  onChange={(event) => setLinkChoice(event.target.value)}
                  aria-label="Tenant user to link"
                >
                  <option value="">Link an unlinked tenant user…</option>
                  {linkable.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name} ({member.email})
                    </option>
                  ))}
                </select>
                <BusyButton
                  className={SECONDARY}
                  busy={busy === 'link'}
                  disabled={!linkChoice}
                  onClick={async () => {
                    const member = linkable.find((item) => item.id === linkChoice)
                    const ok = await simple('link', `${base}/members`, 'POST', { engineerId: linkChoice }, `${member?.name ?? 'User'} linked to ${company.name}.`)
                    if (ok) setLinkChoice('')
                  }}
                >
                  <Link2 className="h-4 w-4" /> Link
                </BusyButton>
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        dismissible={busy !== 'profile'}
        size="lg"
        title="Edit company profile"
        description="Fields marked * are needed for a complete profile; the company name is always required."
        footer={
          <>
            <button type="button" className={SECONDARY} onClick={() => setEditing(false)} disabled={busy === 'profile'}>
              Cancel
            </button>
            <BusyButton type="submit" form={profileFormId} busy={busy === 'profile'} busyLabel="Saving…" className={PRIMARY}>
              Save profile
            </BusyButton>
          </>
        }
      >
        <form id={profileFormId} onSubmit={saveProfile} className="space-y-4">
          {modalError && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{modalError}</p>}
          <CompanyProfileFields
            idPrefix={profileFormId}
            values={profile}
            onChange={(key, value) => setProfile((current) => ({ ...current, [key]: value }))}
            mode="admin"
            disabled={busy === 'profile'}
          />
        </form>
      </Modal>

      <Modal
        open={Boolean(contactForm)}
        onClose={() => setContactForm(null)}
        dismissible={busy !== 'contact'}
        size="md"
        title={contactForm ? `${contactForm.id ? 'Edit' : 'Add'} ${CONTACT_KIND_LABELS[contactForm.kind].toLowerCase()}` : ''}
        footer={
          <>
            <button type="button" className={SECONDARY} onClick={() => setContactForm(null)} disabled={busy === 'contact'}>
              Cancel
            </button>
            <BusyButton type="submit" form={contactFormId} busy={busy === 'contact'} busyLabel="Saving…" className={PRIMARY}>
              Save contact
            </BusyButton>
          </>
        }
      >
        {contactForm && (
          <form id={contactFormId} onSubmit={saveContact} className="space-y-4">
            {modalError && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{modalError}</p>}
            <ContactFields idPrefix={contactFormId} value={contactForm} onChange={setContactForm} disabled={busy === 'contact'} />
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        danger={pendingConfirm?.danger}
        busy={busy !== null}
        onConfirm={() => void runConfirmed()}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  )
}
