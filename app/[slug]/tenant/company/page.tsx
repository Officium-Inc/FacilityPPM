import { Building2, Info, Layers, ShieldAlert, User, UserCheck, Users } from 'lucide-react'
import { getTenantCompany, getTenantCompanyProfile, getTenantPortalContext } from '@/lib/tenant'
import { CompanyDetailsList, ContactCard, PrimaryContact } from '@/components/companies/CompanyProfileView'
import { formatPHT } from '@/lib/utils'

interface Props {
  params: Promise<{ slug: string }>
}

function rolePortal(value: unknown) {
  const row = (Array.isArray(value) ? value[0] : value) as { portal?: string } | null | undefined
  return row?.portal ?? null
}

function Section({ title, icon: Icon, children, className }: { title: string; icon: React.ElementType; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-gray-200 bg-white ${className ?? ''}`}>
      <div className="flex items-center gap-2 border-b border-gray-100 px-5 py-4">
        <Icon className="h-4 w-4 text-gray-400" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}

/**
 * The tenant's company (read-only, D34): its profile, contacts, leased units and the colleagues who share its
 * requests. After the first-time setup only the property management office changes these details.
 */
export default async function TenantCompanyPage({ params }: Props) {
  const { slug } = await params
  const context = await getTenantPortalContext(slug)
  const [companyContext, profile] = await Promise.all([getTenantCompany(context), getTenantCompanyProfile(context)])
  if (!companyContext) return null
  const { company, units } = companyContext
  const contacts = profile?.contacts ?? []
  const representatives = contacts.filter((contact) => contact.kind === 'representative')
  const emergency = contacts.filter((contact) => contact.kind === 'emergency')

  const { data: memberRows } = await context.service
    .from('engineers')
    .select('id, full_name, email, property_role:property_roles(portal)')
    .eq('property_id', context.property.id)
    .eq('company_id', company.id)
    .eq('is_active', true)
    .order('full_name')

  const colleagues = (memberRows ?? []).filter((member) => rolePortal(member.property_role) === 'tenant')

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-gray-900">{company.name}</h2>
        <p className="mt-0.5 text-sm text-gray-500">Your company at {context.property.name}.</p>
      </div>

      <p className="flex items-start gap-2 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
        To change any of these details, contact the property management office.
      </p>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Section title="Company information" icon={Building2}>
            <CompanyDetailsList company={company} />
          </Section>

          <Section title="Contacts" icon={UserCheck}>
            <div className="space-y-6">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">Primary contact</h4>
                <PrimaryContact company={company} />
              </div>
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">Authorized representatives</h4>
                {representatives.length === 0 ? (
                  <p className="text-sm text-gray-500">None on file.</p>
                ) : (
                  <ul className="space-y-2">
                    {representatives.map((contact) => <ContactCard key={contact.id} contact={contact} />)}
                  </ul>
                )}
              </div>
              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Emergency contacts
                </h4>
                {emergency.length === 0 ? (
                  <p className="text-sm text-gray-500">None on file.</p>
                ) : (
                  <ul className="space-y-2">
                    {emergency.map((contact) => <ContactCard key={contact.id} contact={contact} />)}
                  </ul>
                )}
              </div>
            </div>
          </Section>
        </div>

        <div className="space-y-6">
          <Section title="Units" icon={Layers}>
            {units.length === 0 ? (
              <p className="text-sm text-gray-500">No unit is leased to your company yet. Contact the property management office.</p>
            ) : (
              <ul className="space-y-2">
                {units.map((unit) => (
                  <li key={unit.id} className="flex items-start gap-2 text-sm text-gray-800">
                    <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden="true" />
                    <span>
                      {unit.location}
                      <span className="block text-xs text-gray-500">Since {formatPHT(`${unit.startsOn}T00:00:00+08:00`)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`Colleagues (${colleagues.length})`} icon={Users}>
            <p className="mb-3 text-xs text-gray-500">
              Everyone listed here can see, approve and sign off your company&apos;s service reports.
            </p>
            <ul className="-my-2 divide-y divide-gray-100">
              {colleagues.map((member) => (
                <li key={member.id} className="py-2 text-sm">
                  <span className="flex items-center gap-1.5 font-medium text-gray-900">
                    <User className="h-3.5 w-3.5 text-gray-400" aria-hidden="true" />
                    {member.full_name}
                    {member.id === context.actor.engineerId && <span className="text-xs font-normal text-gray-400">(you)</span>}
                  </span>
                  <span className="break-all text-xs text-gray-500">{member.email}</span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  )
}
