# Portal & Role Permission Matrix

The tables below are the **default roles** every property starts with. Since D32 Administrators create custom roles
per property (Settings → Roles & Permissions) from the same permission keys (`lib/authz/catalog.ts`), so a custom
role's column is whatever its grants say. **Deny by default**: an action not listed, or a role without ✅/🔒,
is forbidden. Cells tagged `Dn` were defaulted when the rewrite was planned — see the
[decision log](#decision-log) and update both the cell and the log if the product owner overrides one.

Legend: ✅ allowed · 🔒 allowed with the scope noted · ❌ forbidden

## Roles

| Portal | Role (spec) | Code value | Where it lives | Scope |
|---|---|---|---|---|
| Provider Dashboard (UI: "Platform Admin") | Provider | `app_metadata.role = 'provider'` | Supabase `app_metadata` (service role only) | All organizations and properties |
| Org portal (`/org/[orgSlug]`) | Org Admin (`owner` / `admin`) | `organization_members.org_role` | `organization_members` per organization; access list `app_metadata.org_ids` | Every property of the organization, as Administrator (D30) |
| Admin Portal | Administrator | `admin` | `engineers.role_id → roles.name` per property | One property |
| Admin Portal | Property Manager | `property_manager` | same | One property |
| Admin Portal | Head Engineer | `head_engineer` | same | One property |
| Admin Portal | Service Group | `service_group` (stored as `'service group'` before migration 020) | same | Work assigned to them |
| Tenant Portal | Tenant | `tenant` | same, plus `engineers.company_id` | Their company's floor(s) |
| — | Viewer (legacy) | `viewer` | `lib/roles.ts` | **Retired** (D1) — no access |

A user can belong to several properties (`app_metadata.property_ids[]`) with a different role in each.
Always resolve the role **for the property being acted on**, not the "active" one. A user with no active
`engineers` row for that property has no access to it, whatever `app_metadata` says. Org Admins reach their
organization's properties through `app_metadata.org_ids` plus their org-managed Administrator rows (D30).

## Provider Dashboard (Platform Admin)

| Action | Provider | Org Admin | Any property role |
|---|---|---|---|
| Create an organization (+ first Owner invitation) | ✅ (D29) | ❌ | ❌ |
| Create a property inside an organization (name, slug, type) | ✅ (D29) | ❌ | ❌ |
| Terminate / reactivate an organization: suspend the license, terminate every property (D23) | ✅ (D29) | ❌ | ❌ |
| Hard-delete a property, or an organization without properties (typed confirmation) | ✅ | ❌ | ❌ |
| Add, revoke, suspend, renew the organization license (`license_status`, `license_expires_at`) | ✅ (D17, D24, D29) | ❌ (read) | ❌ |
| Invite / change / remove Org Admins | ✅ (may change the last owner) | 🔒 owners manage owners (D30) | ❌ |
| Edit the organization profile | ✅ | ✅ | ❌ |
| View activity of any property (work orders, events, audit log, KPIs) | ✅ read | ❌ | ❌ |
| Create/deactivate user accounts in any property | ✅ (not org-managed rows) | — (Administrator in the property) | ❌ |
| Manage provider users | ❌ in app — Supabase dashboard only | ❌ | ❌ |
| Open a property's Admin Portal | 🔒 read-only support view, audit-logged (D2) | ✅ as Administrator | per role |

## Admin Portal — property customization

| Action | Admin | Property Mgr | Head Eng | Service Group | Tenant |
|---|---|---|---|---|---|
| Edit property profile (name, legal name, fax) and Report Settings (logo, title, sections, terms) — `property.profile.edit` | ✅ | ✅ (D3) | ❌ | ❌ | ❌ |
| Add / generate / rename / remove floors; add, edit, divide and remove units (`floors.manage`) | ✅ | ❌ (D4) | ❌ | ❌ | ❌ |
| Lease a unit or a whole floor to a company; end leases (`leases.manage`) | ✅ | ❌ (D4, D39) | ❌ | ❌ | ❌ |
| View floors, units and leases (`floors.view`) | ✅ | ✅ | ✅ | ❌ | 🔒 the units their company leases now (D39) |
| Add / edit / deactivate tenant companies, their profile and contacts (Tenant Companies, `companies.manage`) | ✅ | ✅ (D5, D34) | ❌ | ❌ | ❌ |
| View tenant companies and their profiles (`floors.view`) | ✅ | ✅ | ✅ | ❌ | 🔒 own company, read-only (D34) |
| Complete the company's first-time setup (only while the profile is incomplete) | ❌ | ❌ | ❌ | ❌ | 🔒 any member of the company, once (D34) |
| Invite / deactivate tenant users (under a company) | ✅ | ✅ (D5) | ❌ | ❌ | ❌ |
| Invite / deactivate Head Engineer, Service Group | ✅ | ✅ (D6 → D32 escalation rule) | ❌ | ❌ | ❌ |
| Invite / deactivate Administrator, Property Manager | ✅ | ❌ (D6 → D32 escalation rule) | ❌ | ❌ | ❌ |
| Change a member's role | ✅ (never to/from provider) | 🔒 only to roles with less access than their own (D32) | ❌ | ❌ | ❌ |
| Create / edit / delete roles (`roles.manage`) | ✅ | ❌ (grantable) | ❌ | ❌ | ❌ |
| Read the audit log (`audit.view`) | ✅ | ✅ | ❌ | ❌ | ❌ |
| Integrations (e.g. Monday.com) | ✅ | ✅ | ❌ | ❌ | ❌ |
| Assets, PPM schedules, reports (existing modules) | ✅ | ✅ | ✅ | ❌ | ❌ (D15) |

## Work requests

| Action | Admin | Property Mgr | Head Eng | Service Group | Tenant |
|---|---|---|---|---|---|
| Submit a work request | 🔒 on behalf of a company (D7) | 🔒 on behalf (D7) | 🔒 on behalf (D7) | ❌ | 🔒 own company, own floor(s) |
| View work requests | ✅ property | ✅ property | ✅ property | 🔒 assigned (D14) | 🔒 own company (D10) |
| Review: start inspection, prepare/revise costing, verify or send back for rework (D28) | ✅ | ✅ | ✅ | ❌ | ❌ |
| Record inspection findings | ✅ | ✅ | ✅ | 🔒 assigned (D20) | ❌ |
| Waive charges (and remove a waiver) | ✅ (D32, supersedes D8) | ✅ | ❌ | ❌ | ❌ |
| View the Waived Orders list | ✅ | ✅ | ❌ | ❌ | ❌ |
| Assign engineers / Service Group | ✅ | ✅ | ✅ | ❌ | ❌ |
| Start work, update progress, upload completion evidence | ✅ | ✅ | ✅ | 🔒 assigned (D14) | ❌ |
| Cancel | ✅ | ✅ | ✅ (D9) | ❌ | 🔒 own company, status `new_report` only (D9) |
| Approve / reject costing | ❌ | ❌ | ❌ | ❌ | 🔒 own company, in portal or token link (D13, D21, D22) |
| Sign off / reject completion | ❌ | ❌ | ❌ | ❌ | 🔒 own company, in portal or token link (D13, D21, D22) |
| Comment | ✅ | ✅ | ✅ | 🔒 assigned | 🔒 own company |
| Download PDFs (report, receipt, costing, audit) | ✅ | ✅ | ✅ | 🔒 assigned | 🔒 own company |

## Announcements (Admin Portal, Tenant Portal Home)

| Action | Admin | Property Mgr | Head Eng | Service Group | Tenant |
|---|---|---|---|---|---|
| View announcements, their audience, delivery and readership (`announcements.view`) | ✅ | ✅ | ✅ | ❌ | 🔒 published posts for their company only, on Home (D35) |
| Write, publish, schedule, pin, archive; Announcement Settings (`announcements.manage`) | ✅ | ✅ | ❌ | ❌ | ❌ |
| React and comment (`announcements.engage`) | ✅ as management | ✅ as management | ❌ | ❌ | 🔒 as the announcement's engagement allows (D35) |
| Hide or remove comments (`announcements.moderate`) | ✅ | ✅ | ❌ | ❌ | ❌ |

Platform Admin reads announcements in the support view (`announcements.view` has `provider: true`) and changes nothing.

## Tenant forms (Admin Portal → Form Submissions, Tenant Portal → Forms)

| Action | Admin | Property Mgr | Head Eng | Service Group | Tenant |
|---|---|---|---|---|---|
| View forms, their files, history and PDFs (`forms.view`) | ✅ (never tenant drafts) | ✅ (never tenant drafts) | ✅ (never tenant drafts) | 🔒 forms they review or requested (D38) | 🔒 their company's, drafts included |
| Start, fill in, save, attach documents, submit and resubmit (`forms.submit`) | ❌ | ❌ | ❌ | ❌ | 🔒 their company's drafts and returned forms (D34 setup gate) |
| Request forms from a work order's tenant company; cancel a request (`forms.request`) | ✅ | ✅ | ✅ | 🔒 their assigned work orders | ❌ |
| Approve, return or reject; fill the staff fields; assign the reviewer (property scope) (`forms.review`) | ✅ | ✅ | ✅ | ❌ | ❌ |
| Form templates: enable, settings, audience, required fields and documents, custom fields, publish, control numbers (`forms.manage`) | ✅ | ✅ | ❌ | ❌ | ❌ |

Platform Admin reads staff-visible forms in the support view (`forms.view` has `provider: true`), never a tenant
draft, and changes nothing. Opening a pending form marks it "seen" only for staff members (D38).

## Scope rules that every check must apply

- **Property**: `record.property_id ∈ app_metadata.property_ids` (provider bypass only for provider actions
  and the read-only support view).
- **Membership**: an `engineers` row for `(user_id, property_id)` with `is_active = true` and a role from
  the table above. Missing row, inactive row, empty or retired role ⇒ deny.
- **Role**: role of that row is in the ✅/🔒 set for the action.
- **Tenant company**: `record.company_id = actor.company_id`. Never use free-text email/contact matching.
- **Service Group assignment**: `record.engineer_id = actor.engineer_id`.
- **License**: property `license_status <> 'suspended'` and not past `license_expires_at` for every
  non-provider action.

## Data model (rewrite)

All tables carry `property_id` and have RLS enabled.

- `floors (id, property_id, building_id null, label, level, sort_order)`, unique `(property_id, label)` (D12)
- `tenant_companies (id, property_id, name, contact_name, contact_email, contact_phone, is_active)` plus the profile
  (029): `legal_name, business_type, industry, business_address, main_phone, fax, tin, company_email, website,
  other_info, setup_completed_at, setup_completed_by`
- `tenant_company_contacts (id, property_id, company_id, kind representative|emergency, full_name, job_title, email,
  phone, relationship, sort_order)` (D34)
- `units (id, property_id, floor_id null, label, unit_type suite|whole_floor|residence|common_area, area_sqm,
  is_active, sort_order)`; one whole-floor unit per floor (D39)
- `unit_occupancies (id, property_id, unit_id, company_id, starts_on, ends_on null)` — leases, at most one open
  lease per unit; one company may lease several units or whole floors (D11, D39). `floor_occupancies` is legacy
  (copied by 032)
- `engineers.company_id` — required for `tenant` members, null for staff
- `work_orders.company_id`, `work_orders.unit_id`, `work_orders.floor_id` — set server-side from the submitter's
  company and the unit they pick from that company's current leases (staff may also name a common area), never
  trusted from the request body (`resolveRequestUnit`)
- `form_templates` / `form_template_versions` / `form_template_companies` and `form_submissions` (company_id from the
  tenant's membership or the work order, never the body) with `_revisions`, `_events`, `_files` (031, D38)

## Decision log

Defaults chosen on 2026-11-03 while planning the rewrite (least privilege, keeping current behavior where
the spec is silent). Override by editing the table cell and the entry here.

| ID | Decision | Why |
|---|---|---|
| D1 | `viewer` is retired: no portal access; existing viewers are deactivated and listed for an Admin to reassign | Not in the spec; least privilege |
| D2 | Provider sees a property's Admin Portal read-only; changes go through the Provider Dashboard | Today the provider silently becomes `admin`; writes should be explicit and audited |
| D3 | Property Manager may edit the property profile | Matches current code (`MANAGE_ROLES`) |
| D4 | Floors and floor-tenant assignment are Administrator-only | Spec: "Administrators can also customize their property" |
| D5 | Admin and Property Manager manage tenant companies and tenant users | Spec: Admin Portal users "add tenants"; PM "manages the building" |
| D6 | PM manages Head Engineer / Service Group / tenants but not Admins or other PMs. **Generalized by D32**: anyone but an Administrator may give or manage only roles strictly below their own access | Prevents privilege escalation by PMs |
| D7 | Admin, PM, Head Engineer may submit on behalf of a tenant company (must pick company + floor) | Current admin "Service Report" page does this |
| D8 | ``Waiving charges is **Property Manager only**`` **Superseded by D32**: the locked Administrator role holds every staff permission, waiving included; waiving stays a separate permission any role can be given | Product owner decision (2026-11-05), superseded 2026-11-26 |
| D9 | Head Engineer may cancel; tenants may cancel their company's request only while `new_report` | Head Engineer leads the job; tenants can withdraw before inspection starts |
| D10 | Tenants see all requests of their company, not only their own submissions | Spec frames the portal per company |
| D11 | A company can occupy several floors; a floor has at most one current company | Spec: each floor is occupied by a different company |
| D12 | Floors belong to the property (optional `building_id`); sites/buildings stay for assets | One building per property today |
| D13 | Emailed token links for costing approval and sign-off stay, hardened (hashed, atomic single use), alongside in-portal approval | External tenant contacts may not have accounts |
| D14 | Service Group only sees and acts on work orders assigned to them | Spec: "personnel who can be assigned to work requests" |
| D15 | Assets, PPM schedules, inventory and reports are kept as-is (staff only); only authorization and RLS are hardened | Not in the spec; avoid scope creep |
| D16 | Tests: Vitest for the permission matrix and route guards; RLS verified with a SQL script on a staging project | No test runner exists today |
| D17 | Licenses = existing `license_status` (`active`/`trial`/`suspended`) + new `license_expires_at`; expired is treated as suspended; changes audit-logged | Spec: "add and revoke licenses" |
| D18 | "Account" = a property account. Terminate = suspend license, deactivate all members, ban their auth users; hard delete stays a separate typed-confirmation action | Spec: "create and terminate accounts"; termination must be reversible by default |
| D19 | Existing tenant users are **not** auto-linked to companies (user decision 2026-11-05). Until an Admin/PM links them, they see a "not linked to a company" page and no requests; linking also sets `company_id` on their earlier requests; work orders without a company stay staff-only | Avoids guessing company membership from free text |
| D20 | The Service Group member assigned to inspect a request may record the inspection findings | The workflow assigns a Service Group member as inspector |
| D21 | Any active tenant of the request's company may approve the estimate or sign off in the portal; the decision is recorded under the signed-in member's name (not a typed name). Link expiry applies only to emailed links | Company-scoped access (D10); identity comes from the session |
| D22 | A costing or sign-off decision is accepted only while the work order is still waiting for it (`pending_approval`, or `verified` / legacy `svc_submitted` with a link) and is written with a conditional update, so it can be recorded once | Stops an old link from re-opening a waived or re-costed order, and stops double submissions |
| D23 | Terminating an account suspends the license, deactivates the property's active members and bans only users with no active membership in another property; the property id is added to the user's `app_metadata.terminated_property_ids` and the deactivated member ids are kept in the `account.terminated` audit entry. Reactivation restores exactly those members and lifts the ban once no terminated property remains | A user who also works in another building must keep that access; reactivation must not revive members an Administrator had deactivated |
| D24 | License expiry is a date: the license ends at 23:59:59 Philippine time on that day; dates in the past are rejected (suspend instead). Every provider change (license, rename, members, invitations, termination, deletion) and each support view (at most once per 30 minutes) is written to `audit_log` with `metadata.actor_role = 'provider'` | Business timezone; "view the activity of each property" includes provider actions |
| D25 | RLS is read-only defense in depth that mirrors this matrix (migration 022): `authenticated` gets SELECT policies scoped by role, active membership, usable license and `app_metadata.property_ids` (staff: property; Service Group: assigned work; tenants: their company); there are no INSERT/UPDATE/DELETE policies or privileges, `anon` has no table access, and `invitations` / `property_monday_integrations` have no policies. All writes go through server routes with the service role after `lib/authz` checks | The app never writes through the Data API; a leaked JWT must not allow writes or cross-company reads |
| D26 | Files are private (migration 023): the `receipts` and `evidence` buckets are not public and have no storage policies. Signed-in users open files through `/api/files/<bucket>/<path>`, which requires `workRequest.view` on the owning work order (or being the uploader of a not-yet-submitted tenant photo) and redirects to a 60 s signed URL; public sign-off pages get 1 h signed URLs; PDFs and the Monday sync download with the service role. Stored public-object URLs stay unchanged in the database as file identifiers | Tenant photos and receipts were readable by anyone with the URL; keeping URLs as identifiers avoids a data migration |
| D27 | Link tokens (sign-off, cost approval, invitation) are stored only as SHA-256 hashes in `*_token_hash` columns (migration 024); the raw token exists only in the emailed link. Existing tokens were hashed in place so sent links keep working; CHECK constraints forbid storing a raw token again, and API responses and pages never return a token or its hash to the browser | A database or log leak must not expose working links |
| D28 | At Final Verification the head engineer (any role with `workRequest.review`) may send `svc_submitted` work back to Work Execution (`in_progress`) instead of approving it (`POST /api/work-orders/[id]/send-back`). A note is required and becomes the reason the engineer sees; it is a conditional single-use update (`verify` is guarded the same way, so only one decision wins) that also clears any legacy sign-off link. It is recorded in `approval_trail` (`final_verification` / `rejected`) and as a `verification_sent_back` event, shown in the audit report, and the assigned engineer gets an in-app notification. Unlike a tenant sign-off rejection, no corrective work order is created | Quality check before the tenant sees the work; the same order is redone and resubmitted |
| D29 | An **Organization** sits above properties (migration 025): the client account, its profile and the **license**. Only Platform Admin creates organizations and properties; every property belongs to one organization and has a `property_type` (`commercial` / `corporate` / `residential`). The license is edited on the organization and mirrored onto its properties; the license that applies is the most restrictive of the organization's and the property's (`effectiveLicenseState`), and a property whose organization row is missing fails closed. Termination is organization-wide: it suspends the license and runs the D23 termination for every property; reactivation restores every terminated property. Existing properties were backfilled with one organization each (a terminated property got an `organization.terminated` entry). An organization can only be deleted once it has no properties | Whiteboard model (Organization → Property → Floors/Units → Tenant); one license per client |
| D30 | **Org Admins** (`organization_members`, role `owner` or `admin`) are Administrators in every property of their organization, including properties added later. The Administrator rows are org-managed (`engineers.org_member_id`): taking over a member row of their own keeps its previous state in `org_restore`, and removing or deactivating the Org Admin restores that row or deletes the row the organization created. Property-level member routes refuse to change or remove org-managed rows (409). Org Admins edit the organization profile and manage Org Admins in the org portal; only owners give, change or remove the owner role, the organization keeps at least one active owner, and nobody changes their own org access (Platform Admin may override). Org Admins reach properties through `app_metadata.org_ids`, not one `property_ids` entry per property; `syncUserAccess()` rebuilds both lists from the database rows (on sign-in and after every membership change) | Plan decisions 1, 2 and 6; a JWT that does not grow with each property |
| D31 | API routes never act on the "active property" (`app_metadata.property_id`): every property-scoped route names the property in its URL (`/api/properties/[slug]/…`, `authorizeForSlug`) and `authorize()` has no active-property fallback. The active property only chooses where a user lands after signing in | Two tabs on two properties wrote to the wrong one |

| D32 | **Custom roles per property** (migrations 026/027). A role belongs to one property and one portal (staff = Admin Portal, tenant = Tenant Portal; fixed at creation) and holds grants: a permission key from `lib/authz/catalog.ts` (mirrored by `permission_keys`) with a scope (staff: `property` or `assigned`; tenant: `company`). Granting a key also grants what it implies (e.g. execute ⇒ view, at the same scope or narrower). Every property is seeded once with the 5 default roles (the matrix above); defaults are editable and deletable, a deleted default never comes back. The **Administrator** role is locked: every staff key at property scope, computed (so new modules are included), never edited or deleted. **Escalation rule** (replaces D6): Administrators (and so Org Admins) are exempt; anyone else may give, manage, edit or delete a staff role only when its grants are a strict subset of their own, and may give tenant roles when they hold `members.manage`. Nobody edits the role they hold; the last active Administrator cannot be demoted, deactivated or removed. Only `roles.manage` (Administrator by default) edits roles. Unknown keys and scopes fail closed. RLS reads permissions, not role names | Whiteboard decisions 3, 5, 6, 7; multi-tenant RBAC practice (roles scoped to the tenant, built from permission primitives, escalation guardrails) |
| D33 | Staff roles have a **work type**: None (office roles, e.g. Administrator, Property Manager), Engineer (the supervising engineer, e.g. Head Engineer) or Service Group (manpower). Only members whose role is **Service Group** can be picked when work is assigned: for the inspection when the role holds `workRequest.inspect`, for the work (assign step and PPM "Assigned to") when it holds `workRequest.execute`. Lists and routes apply the same rule (`loadAssignableMembers` / `isEligibleAssignee`), so Administrators and Org Admins are never assignable. Tenant roles have no work type | User decision 2026-11-26: "Service Group is the manpower assigned to fix the requested issue" |
| D34 | **Tenant company profile and first-time setup** (migration 029). A company's profile is complete with a name, registered name, business type, business address, main phone, TIN, a primary contact (name, email, phone), at least one authorized representative (name, position, email, phone) and one emergency contact (name, phone) — `lib/company-profile.ts`. While it is incomplete and `setup_completed_at` is null, the Tenant Portal layout shows a setup dialog that cannot be dismissed instead of the page, and tenant write routes answer 403 `company_setup_required` (`tenantSetupBlock`: service requests and uploads, cancel, comments, costing and sign-off decisions; emailed token links are not gated). Any active tenant member of the company may complete it, once: `complete_company_setup()` saves the profile and contacts in one conditional transaction (service role only), so concurrent submissions cannot both win. Staff with `companies.manage` filling every required field also completes it (`markSetupCompleteIfReady`). Afterwards tenants read their company's profile and only staff change it. No new permission key: staff read with `floors.view`, tenants their own company (RLS mirrors `tenant_companies`) | User decisions 2026-12-03 (Tenant360 features brief: reduce admin workload, mandatory setup, required fields) |
| D35 | **Announcements** (migration 030). A property's announcements are written and managed by staff with `announcements.manage` (Admin Portal → Announcements); drafts, scheduled and archived posts are staff-only. Tenants see a post on their Home when it is published, its `publish_at` has passed and its audience includes their company: all companies, chosen companies, or the companies currently occupying chosen floors (buildings are legacy, floors stand in for them). Visibility is computed from `now()` in RLS (`private.visible_announcement_ids()`) and in the app, so it never waits for the scheduler. **Engagement**: the announcement's mode (or the property default) — read-only, reactions, comments, full — limited by the Announcement Settings' global switches (reactions, comments, replies, edit/delete own) and by the member's `announcements.engage` grant; archived posts are read-only; checked by every engagement route (`resolveEngagement`) and mirrored in the UI. One reaction per member. Replies are one level deep. Tenants see management replies, their own company's comments and reactions, and other companies' only when `cross_company_visibility` is on (default off); hidden/removed/deleted comments are visible to their author and staff only. Moderators (`announcements.moderate`, while moderation is on) hide, restore or remove comments, audited. Rich text is Tiptap JSON kept to a whitelist (`lib/rich-text/schema.ts`; links http/https/mailto, images only from the post's own uploads) and rendered without HTML; emails escape everything. Files live under `announcements/<property>/<announcement>/` and `/api/files` serves them only to staff with view or tenants who can see the post | Tenant360 features brief (announcements, engagement settings, Home feed); least privilege for cross-company content |
| D36 | **Notifications and the scheduler**. Bell notifications carry a `dedupe_key` (unique per member), so an event notifies each member once however often it is retried. Announcement delivery is idempotent: publish-now claims the post and dispatches immediately; Supabase pg_cron calls `/api/cron/dispatch` every 5 minutes (machine-only, `Authorization: Bearer <CRON_SECRET>` compared in constant time, `audit-allow` reviewed) for scheduled posts and pending emails. Claims use conditional updates / `for update skip locked` with a 15-minute takeover, emails are BCC batches of 50 within a daily cap with at most 3 attempts per recipient. Links in notifications point to the recipient's portal | No scheduler existed; Gmail sending limits; retries must not duplicate |
| D37 | **New permission modules on existing properties**. A migration that adds keys also updates the default-role templates for new properties (full `seed_property_roles`) and **backfills** the same new default grants onto the default roles (by `system_key`) of existing properties. Only keys of the new module are added; nothing else of a customized default role changes, and deleted default roles are not recreated. Tests check that each BACKFILL block equals the change of its TEMPLATES block | Existing Property Managers and tenants need the new features without a manual role edit; customizations are otherwise preserved |
| D38 | **Tenant forms** (migration 031). Four built-in forms (Elevator Request, Hot Work Permit, Tools & Equipment Entry, Workers Access Permit) keep their printed layout and wording (`lib/forms/builtin.ts`, `components/pdf/forms/`); custom forms are built from whitelisted fields (`parseFormSchema`) and print in a standard layout. Built-ins are seeded **off** per property. A template publishes **versions**; a form pins the version it was started on, so template changes never alter it. **Lifecycle** (`lib/forms/status.ts`): draft → pending (submit) → approved / returned / rejected (staff, remarks required to return or reject; staff fields filled on decision); a returned form is resubmitted as a new revision (snapshot in `form_submission_revisions`); requested forms can be cancelled by staff. Every transition is a conditional update on status and revision. **Visibility**: tenants see their company's forms; staff never see a tenant-started draft (the tenant has not shared it) — requested forms they see from the start; `assigned` scope means the forms the member reviews or requested (`submissionScopeRecord`, `applySubmissionScope`, RLS `private.visible_form_submission_ids()`, which also covers the Platform Admin and the detail tables). **Requests**: `forms.request` is checked against the work order; the company is the work order's; enabled templates only, whatever their tenant audience. **Seen**: the first staff member to open a pending form marks it seen for that revision (POST from the browser after render, never on prefetch; the Platform Admin never marks), history kept as `seen` events; resubmitting resets it. Control numbers are assigned at first submission per template (`next_form_control_number`, service role) and can be moved forward to continue a paper series, never back. Supporting documents are sniffed and stored under `forms/<property>/<submission>/`; the reference PDF under `form-templates/<property>/<template>/`. **Document forms** (custom forms written as a document, PandaDoc-style): the template is a whitelisted Tiptap document (`lib/forms/document.ts`) with fields placed in the text and tables, signature blocks, repeating tables and merge fields; its fields are extracted, so validation, staff-only fields, prefill and review are the same as for any form, and the PDF follows the document. Their images are the template's own uploads (`img-*.png`), served to anyone who can use the template. Fields can also be placed freely on the page (stored on the document, pinned to a block id) under the same key and staff-field rules; tenants fill a document form on its page or as a plain list of its fields (phones). Pricing tables: items, prices, discounts and the tax rate are set in the template; the answer holds only quantities the template lets the filler change (within its limits) and which optional items are included, and totals are always counted again from the pinned version (`lib/forms/pricing.ts`). None of this changes who may fill or see what | Tenant360 features brief (forms, requests from work orders, review, seen indicator, templates); tenant drafts are private until submitted |
| D39 | **Units and leases** (migration 032, organization rebuild phase B). A property's floors hold **units**: suites and residences (leased), common areas (lobby, pantry, parking: named on requests, never leased) and one **whole-floor unit** per floor, kept by a trigger. While a floor is undivided its whole-floor unit is what is leased; adding the first suite or residence retires it (refused while it is leased — the lease ends first) and removing the last restores it. Spaces without a floor (a house, the parking) are units with no floor. A **lease** gives a unit to a company from `starts_on`; at most one open lease per unit; "lease whole floor" leases every vacant unit of the floor and stops if another company leases one. Leasing is its own key, `leases.manage` (Administrator by default; roles that held `floors.manage` keep the power), audited on the company. Requests store the unit and its floor: tenants pick one of their company's leased units (a single unit is picked automatically), staff also common areas; never taken from the body alone. A floor audience of an announcement reaches the companies leasing a unit on it now. Tenants read the units their company leases now, those units' floors and their own leases. Deactivating a company ends its leases. Units with history are retired, not deleted. Wording follows the property type (tenant company / department / household) | Rebuild plan decisions 4 (units under floors; several units or a whole floor per tenant; a house is one unit) and 8; leases must never change silently |

The permissions in code are `lib/authz/catalog.ts` (keys) and `lib/authz/templates.ts` (the default roles);
`tests/authz/permissions.test.ts` mirrors this file row by row for the default roles and checks the latest default-role
seed of the migrations (`tests/helpers/migrations.ts`); `tests/authz/migrations.test.ts` checks each migration's
backfill (D37).
