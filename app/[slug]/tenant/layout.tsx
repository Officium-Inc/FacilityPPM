import TenantSidebar from '@/components/tenant/TenantSidebar'
import TenantNotLinked from '@/components/tenant/TenantNotLinked'
import CompanySetupModal from '@/components/tenant/CompanySetupModal'
import Topbar from '@/components/layout/Topbar'
import { getTenantCompanyProfile, getTenantPortalContext } from '@/lib/tenant'
import { can, isUnlinkedTenant } from '@/lib/authz/permissions'
import { needsCompanySetup, toContactInput, toProfileInput } from '@/lib/company-profile'

export default async function TenantLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: { slug: string }
}) {
  const { slug } = params
  const context = await getTenantPortalContext(slug)
  // Tenants not linked to a company yet have no request access (D19)
  const unlinked = isUnlinkedTenant(context.actor)
  // An incomplete company profile must be completed before anything else (D34); the APIs refuse tenant writes too
  const companyProfile = unlinked ? null : await getTenantCompanyProfile(context)
  const setupRequired = Boolean(companyProfile && needsCompanySetup(companyProfile.company, companyProfile.contacts))

  return (
    <div className="flex h-dvh overflow-hidden bg-gray-50">
      <TenantSidebar slug={slug} propertyName={context.property.name} showForms={!unlinked && can(context.actor, 'forms.view')} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          title={`${context.property.name} Tenant Portal`}
          slug={slug}
          propertyId={context.property.id}
        />
        <main className="flex-1 overflow-y-auto bg-gray-50">
          <div className="min-h-full p-4 sm:p-6">
            {unlinked ? (
              <TenantNotLinked propertyName={context.property.name} />
            ) : setupRequired && companyProfile ? (
              <>
                <div className="mx-auto max-w-xl rounded-xl border border-gray-200 bg-white p-6 text-center text-sm text-gray-600">
                  Complete your company profile to start using the Tenant Portal.
                </div>
                <CompanySetupModal
                  slug={slug}
                  propertyName={context.property.name}
                  profile={toProfileInput(companyProfile.company)}
                  contacts={companyProfile.contacts.map(toContactInput)}
                  member={{ name: context.engineer.full_name, email: context.engineer.email || (context.user.email ?? '') }}
                />
              </>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
