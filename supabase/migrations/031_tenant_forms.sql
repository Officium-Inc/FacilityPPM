-- 031_tenant_forms.sql
-- Tenant forms (D38): digital versions of the property's forms (Elevator Request, Hot Work Permit, Tools and
-- Equipment Entry, Workers Access Permit, and custom forms built in the Admin Portal), filled in the Tenant Portal,
-- requested by engineers from work orders, and reviewed in Admin Portal → Form Submissions.
--
--   permission_keys            forms.view / .submit / .request / .review / .manage (module forms)
--   seed_property_roles()      default roles of new properties include them (TEMPLATES block, full list)
--   backfill                   existing properties' default roles get the new defaults (BACKFILL block, D37)
--   form_templates             per property: built-in or custom, enabled, audience, reviewer, control numbers
--   form_template_versions     published field definitions; submissions keep the version they were filled on
--   form_template_companies    audience when a template is for selected companies only
--   form_submissions           a company's form: draft → pending → approved / returned / rejected (or cancelled)
--   form_submission_revisions  the data of every submission (revision history)
--   form_submission_events     activity: requested, submitted, seen (per revision), decisions, reviewer changes
--   form_submission_files      supporting documents (receipts bucket, forms/<property>/<submission>/…)
--   form_control_counters      control numbers per template (service role only)
--
-- Visibility (RLS, mirrors lib/forms/status.ts): staff with forms.view see submissions of the property
-- (assigned scope: those they review or requested) except tenant drafts; tenants see their company's
-- submissions and the enabled templates offered to their company.
--
-- Run BEFORE deploying the app version with Tenant Forms, then supabase/tests/rls_check.sql (must return no
-- rows). Safe to re-run.

-- ── Preconditions ──────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('public.announcements') is null then
    raise exception 'Migration 030_announcements.sql has not been applied. Apply 030, then re-run 031.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'notifications' and column_name = 'dedupe_key'
  ) then
    raise exception 'Migration 030_announcements.sql has not been applied (notifications.dedupe_key is missing).';
  end if;
end $$;

-- ── Permission catalog ─────────────────────────────────────────────────────

insert into public.permission_keys (key, module, label, portals, scopes, position) values
-- CATALOG:BEGIN
  ('forms.view', 'forms', 'View forms', '{staff,tenant}', '{property,assigned,company}', 700),
  ('forms.submit', 'forms', 'Fill in and submit forms', '{tenant}', '{company}', 710),
  ('forms.request', 'forms', 'Request forms', '{staff}', '{property,assigned}', 720),
  ('forms.review', 'forms', 'Review forms', '{staff}', '{property,assigned}', 730),
  ('forms.manage', 'forms', 'Manage form templates', '{staff}', '{property}', 740)
-- CATALOG:END
on conflict (key) do update
  set module = excluded.module,
      label = excluded.label,
      portals = excluded.portals,
      scopes = excluded.scopes,
      position = excluded.position;

-- ── Default roles of new properties (the full template list) ───────────────

create or replace function private.seed_property_roles(target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.properties p where p.id = target and p.roles_seeded_at is null) then
    return;
  end if;

  insert into public.property_roles (property_id, name, description, portal, work_type, system_key, is_locked)
  values
    (target, 'Administrator', 'Full access to the property. Cannot be edited or deleted.', 'staff', 'none', 'admin', true),
    (target, 'Property Manager', 'Runs the building: members, tenant companies, settings and every work request.', 'staff', 'none', 'property_manager', false),
    (target, 'Head Engineer', 'Leads the maintenance work: reviews, inspects, assigns and verifies.', 'staff', 'engineer', 'head_engineer', false),
    (target, 'Service Group', 'Manpower assigned to inspect and fix requests. Sees only work assigned to them.', 'staff', 'service_group', 'service_group', false),
    (target, 'Tenant', 'A member of a tenant company: submits and follows the company’s requests.', 'tenant', 'none', 'tenant', false)
  on conflict do nothing;

  insert into public.property_role_permissions (role_id, property_id, permission_key, scope)
  select r.id, r.property_id, t.permission_key, t.scope
  from public.property_roles r
  join (values
-- TEMPLATES:BEGIN
    ('property_manager', 'property.profile.edit', 'property'),
    ('property_manager', 'property.integrations.manage', 'property'),
    ('property_manager', 'floors.view', 'property'),
    ('property_manager', 'companies.manage', 'property'),
    ('property_manager', 'members.view', 'property'),
    ('property_manager', 'members.manage', 'property'),
    ('property_manager', 'audit.view', 'property'),
    ('property_manager', 'maintenance.view', 'property'),
    ('property_manager', 'maintenance.manage', 'property'),
    ('property_manager', 'workRequest.view', 'property'),
    ('property_manager', 'workRequest.submitOnBehalf', 'property'),
    ('property_manager', 'workRequest.review', 'property'),
    ('property_manager', 'workRequest.inspect', 'property'),
    ('property_manager', 'workRequest.assign', 'property'),
    ('property_manager', 'workRequest.execute', 'property'),
    ('property_manager', 'workRequest.cancel', 'property'),
    ('property_manager', 'workRequest.waive', 'property'),
    ('property_manager', 'workRequest.waivedList', 'property'),
    ('property_manager', 'workRequest.comment', 'property'),
    ('property_manager', 'announcements.view', 'property'),
    ('property_manager', 'announcements.manage', 'property'),
    ('property_manager', 'announcements.engage', 'property'),
    ('property_manager', 'announcements.moderate', 'property'),
    ('property_manager', 'forms.view', 'property'),
    ('property_manager', 'forms.request', 'property'),
    ('property_manager', 'forms.review', 'property'),
    ('property_manager', 'forms.manage', 'property'),
    ('head_engineer', 'floors.view', 'property'),
    ('head_engineer', 'members.view', 'property'),
    ('head_engineer', 'maintenance.view', 'property'),
    ('head_engineer', 'maintenance.manage', 'property'),
    ('head_engineer', 'workRequest.view', 'property'),
    ('head_engineer', 'workRequest.submitOnBehalf', 'property'),
    ('head_engineer', 'workRequest.review', 'property'),
    ('head_engineer', 'workRequest.inspect', 'property'),
    ('head_engineer', 'workRequest.assign', 'property'),
    ('head_engineer', 'workRequest.execute', 'property'),
    ('head_engineer', 'workRequest.cancel', 'property'),
    ('head_engineer', 'workRequest.comment', 'property'),
    ('head_engineer', 'announcements.view', 'property'),
    ('head_engineer', 'forms.view', 'property'),
    ('head_engineer', 'forms.request', 'property'),
    ('head_engineer', 'forms.review', 'property'),
    ('service_group', 'workRequest.view', 'assigned'),
    ('service_group', 'workRequest.inspect', 'assigned'),
    ('service_group', 'workRequest.execute', 'assigned'),
    ('service_group', 'workRequest.comment', 'assigned'),
    ('service_group', 'forms.view', 'assigned'),
    ('service_group', 'forms.request', 'assigned'),
    ('tenant', 'workRequest.view', 'company'),
    ('tenant', 'workRequest.submit', 'company'),
    ('tenant', 'workRequest.cancel', 'company'),
    ('tenant', 'workRequest.approve', 'company'),
    ('tenant', 'workRequest.comment', 'company'),
    ('tenant', 'announcements.view', 'company'),
    ('tenant', 'announcements.engage', 'company'),
    ('tenant', 'forms.view', 'company'),
    ('tenant', 'forms.submit', 'company')
-- TEMPLATES:END
  ) as t (system_key, permission_key, scope) on t.system_key = r.system_key
  where r.property_id = target
  on conflict do nothing;

  update public.properties set roles_seeded_at = now() where id = target;
end $$;

revoke all on function private.seed_property_roles(uuid) from public, anon, authenticated;
grant execute on function private.seed_property_roles(uuid) to service_role;

-- ── Existing properties: the new defaults on their default roles (D37) ─────

insert into public.property_role_permissions (role_id, property_id, permission_key, scope)
select r.id, r.property_id, t.permission_key, t.scope
from public.property_roles r
join (values
-- BACKFILL:BEGIN
  ('property_manager', 'forms.view', 'property'),
  ('property_manager', 'forms.request', 'property'),
  ('property_manager', 'forms.review', 'property'),
  ('property_manager', 'forms.manage', 'property'),
  ('head_engineer', 'forms.view', 'property'),
  ('head_engineer', 'forms.request', 'property'),
  ('head_engineer', 'forms.review', 'property'),
  ('service_group', 'forms.view', 'assigned'),
  ('service_group', 'forms.request', 'assigned'),
  ('tenant', 'forms.view', 'company'),
  ('tenant', 'forms.submit', 'company')
-- BACKFILL:END
) as t (system_key, permission_key, scope) on t.system_key = r.system_key
on conflict do nothing;

-- ── Templates ──────────────────────────────────────────────────────────────

create table if not exists public.form_templates (
  id                   uuid primary key default gen_random_uuid(),
  property_id          uuid not null references public.properties (id) on delete cascade,
  kind                 text not null check (kind in ('builtin', 'custom')),
  builtin_key          text check (builtin_key in ('elevator_request', 'hot_work_permit', 'tools_equipment_entry', 'workers_access_permit')),
  name                 text not null check (char_length(trim(name)) between 1 and 120),
  description          text check (description is null or char_length(description) <= 500),
  instructions         text check (instructions is null or char_length(instructions) <= 4000),
  is_enabled           boolean not null default false,
  tenant_can_start     boolean not null default true,
  audience_type        text not null default 'all' check (audience_type in ('all', 'companies')),
  default_reviewer_id  uuid references public.engineers (id) on delete set null,
  -- Unpublished changes: the custom form's fields, or a built-in form's required-field choices
  draft_schema         jsonb check (draft_schema is null or (jsonb_typeof(draft_schema) = 'object' and pg_column_size(draft_schema) <= 262144)),
  draft_overrides      jsonb not null default '{}'::jsonb check (jsonb_typeof(draft_overrides) = 'object'),
  draft_documents      jsonb not null default '[]'::jsonb check (jsonb_typeof(draft_documents) = 'array'),
  current_version_id   uuid,
  control_prefix       text not null default '' check (control_prefix ~ '^[A-Z0-9-]{0,10}$'),
  control_digits       integer not null default 4 check (control_digits between 3 and 10),
  reference_pdf_url    text check (reference_pdf_url is null or (char_length(reference_pdf_url) <= 1024 and reference_pdf_url like '%/storage/v1/object/public/receipts/form-templates/%')),
  reference_pdf_name   text check (reference_pdf_name is null or char_length(reference_pdf_name) <= 255),
  sort_order           integer not null default 0,
  archived_at          timestamptz,
  created_by           uuid references public.engineers (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint form_templates_kind_key check ((kind = 'builtin') = (builtin_key is not null)),
  -- Plain unique (NULLs distinct): one row per built-in form per property, any number of custom forms
  constraint form_templates_builtin_unique unique (property_id, builtin_key),
  unique (id, property_id)
);
alter table public.form_templates enable row level security;

create table if not exists public.form_template_versions (
  id                  uuid primary key default gen_random_uuid(),
  template_id         uuid not null,
  property_id         uuid not null,
  version             integer not null check (version >= 1),
  schema              jsonb not null check (jsonb_typeof(schema) = 'object' and pg_column_size(schema) <= 262144),
  required_documents  jsonb not null default '[]'::jsonb check (jsonb_typeof(required_documents) = 'array'),
  published_by        uuid references public.engineers (id) on delete set null,
  created_at          timestamptz not null default now(),
  constraint form_template_versions_unique unique (template_id, version),
  unique (id, property_id),
  foreign key (template_id, property_id) references public.form_templates (id, property_id) on delete cascade
);
alter table public.form_template_versions enable row level security;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'form_templates_current_version_fkey') then
    alter table public.form_templates add constraint form_templates_current_version_fkey
      foreign key (current_version_id) references public.form_template_versions (id) on delete set null;
  end if;
end $$;

create table if not exists public.form_template_companies (
  template_id  uuid not null,
  property_id  uuid not null,
  company_id   uuid not null,
  primary key (template_id, company_id),
  foreign key (template_id, property_id) references public.form_templates (id, property_id) on delete cascade,
  foreign key (company_id, property_id) references public.tenant_companies (id, property_id) on delete cascade
);
alter table public.form_template_companies enable row level security;

-- ── Submissions ────────────────────────────────────────────────────────────

create table if not exists public.form_submissions (
  id                  uuid primary key default gen_random_uuid(),
  property_id         uuid not null,
  company_id          uuid not null,
  template_id         uuid not null,
  version_id          uuid not null references public.form_template_versions (id),
  origin              text not null check (origin in ('tenant', 'requested')),
  status              text not null default 'draft'
                        check (status in ('draft', 'pending', 'approved', 'returned', 'rejected', 'cancelled')),
  data                jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 1048576),
  revision            integer not null default 0 check (revision >= 0),
  control_no          text check (control_no is null or char_length(control_no) <= 24),
  -- Requested by an engineer (usually from a work order)
  work_order_id       uuid references public.work_orders (id) on delete set null,
  request_batch_id    uuid,
  requested_by        uuid references public.engineers (id) on delete set null,
  requested_by_name   text check (requested_by_name is null or char_length(requested_by_name) <= 120),
  request_note        text check (request_note is null or char_length(request_note) <= 2000),
  due_at              timestamptz,
  reminder_sent_at    timestamptz,
  reviewer_id         uuid references public.engineers (id) on delete set null,
  created_by          uuid references public.engineers (id) on delete set null,
  submitted_by        uuid references public.engineers (id) on delete set null,
  submitted_at        timestamptz,
  first_submitted_at  timestamptz,
  decided_by          uuid references public.engineers (id) on delete set null,
  decided_by_name     text check (decided_by_name is null or char_length(decided_by_name) <= 120),
  decided_at          timestamptz,
  decision_remarks    text check (decision_remarks is null or char_length(decision_remarks) <= 2000),
  -- First view by a reviewer of the current revision (history in form_submission_events)
  seen_at             timestamptz,
  seen_by             uuid references public.engineers (id) on delete set null,
  seen_by_name        text check (seen_by_name is null or char_length(seen_by_name) <= 120),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- Named so it does not clash with the column check on revision (Postgres names that form_submissions_revision_check)
  constraint form_submissions_submitted_revision check (status in ('draft', 'cancelled') or revision >= 1),
  constraint form_submissions_remarks_check
    check (status not in ('returned', 'rejected') or char_length(trim(coalesce(decision_remarks, ''))) > 0),
  constraint form_submissions_control_unique unique (template_id, control_no),
  unique (id, property_id),
  foreign key (company_id, property_id) references public.tenant_companies (id, property_id) on delete cascade,
  foreign key (template_id, property_id) references public.form_templates (id, property_id) on delete cascade
);
create index if not exists idx_form_submissions_property_status on public.form_submissions (property_id, status, updated_at desc);
create index if not exists idx_form_submissions_company on public.form_submissions (company_id, status);
create index if not exists idx_form_submissions_work_order on public.form_submissions (work_order_id) where work_order_id is not null;
create index if not exists idx_form_submissions_reviewer on public.form_submissions (reviewer_id) where reviewer_id is not null;
create index if not exists idx_form_submissions_due
  on public.form_submissions (due_at) where status in ('draft', 'returned') and due_at is not null and reminder_sent_at is null;
alter table public.form_submissions enable row level security;

create table if not exists public.form_submission_revisions (
  submission_id      uuid not null,
  property_id        uuid not null,
  revision           integer not null check (revision >= 1),
  data               jsonb not null check (jsonb_typeof(data) = 'object'),
  files              jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  submitted_at       timestamptz not null default now(),
  submitted_by       uuid references public.engineers (id) on delete set null,
  submitted_by_name  text check (submitted_by_name is null or char_length(submitted_by_name) <= 120),
  primary key (submission_id, revision),
  foreign key (submission_id, property_id) references public.form_submissions (id, property_id) on delete cascade
);
alter table public.form_submission_revisions enable row level security;

create table if not exists public.form_submission_events (
  id                 uuid primary key default gen_random_uuid(),
  submission_id      uuid not null,
  property_id        uuid not null,
  event_type         text not null check (event_type in (
                       'requested', 'created', 'submitted', 'resubmitted', 'seen', 'approved', 'returned', 'rejected',
                       'reviewer_assigned', 'cancelled', 'reminder_sent', 'deleted'
                     )),
  revision           integer not null default 0,
  actor_engineer_id  uuid references public.engineers (id) on delete set null,
  actor_name         text check (actor_name is null or char_length(actor_name) <= 120),
  actor_role         text check (actor_role is null or char_length(actor_role) <= 80),
  remarks            text check (remarks is null or char_length(remarks) <= 2000),
  metadata           jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  foreign key (submission_id, property_id) references public.form_submissions (id, property_id) on delete cascade
);
create index if not exists idx_form_submission_events_submission on public.form_submission_events (submission_id, created_at);
-- Seen once per revision: the first reviewer to open a revision is recorded; later opens do not change it
create unique index if not exists form_submission_events_seen_once
  on public.form_submission_events (submission_id, revision) where event_type = 'seen';
alter table public.form_submission_events enable row level security;

create table if not exists public.form_submission_files (
  id               uuid primary key default gen_random_uuid(),
  submission_id    uuid not null,
  property_id      uuid not null,
  requirement_key  text not null check (requirement_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  file_url         text not null check (char_length(file_url) <= 1024 and file_url like '%/storage/v1/object/public/receipts/forms/%'),
  file_name        text not null check (char_length(trim(file_name)) between 1 and 255),
  mime_type        text not null check (char_length(mime_type) <= 120),
  size_bytes       bigint not null check (size_bytes >= 0),
  uploaded_by      uuid references public.engineers (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (submission_id, property_id) references public.form_submissions (id, property_id) on delete cascade
);
create index if not exists idx_form_submission_files_submission on public.form_submission_files (submission_id);
alter table public.form_submission_files enable row level security;

create table if not exists public.form_control_counters (
  template_id  uuid primary key references public.form_templates (id) on delete cascade,
  property_id  uuid not null references public.properties (id) on delete cascade,
  last_value   bigint not null default 0 check (last_value >= 0)
);
-- RLS on and no policy: only the service role reads or writes counters
alter table public.form_control_counters enable row level security;

-- No Data API writes (D25)
revoke all on public.form_templates, public.form_template_versions, public.form_template_companies,
  public.form_submissions, public.form_submission_revisions, public.form_submission_events,
  public.form_submission_files, public.form_control_counters from anon;
revoke insert, update, delete, truncate, references, trigger on public.form_templates, public.form_template_versions,
  public.form_template_companies, public.form_submissions, public.form_submission_revisions,
  public.form_submission_events, public.form_submission_files, public.form_control_counters from authenticated;
revoke select on public.form_control_counters from authenticated;

-- ── Visibility helpers ─────────────────────────────────────────────────────

-- Submissions the caller may read: staff with forms.view (assigned scope: as reviewer or requester) and the
-- Platform Admin, never tenant drafts; tenants their own company's. The detail tables (revisions, events, files)
-- use this helper alone, so a tenant draft's activity and file names stay private too.
create or replace function private.visible_form_submission_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.form_submissions s
  where (s.origin = 'requested' or s.status <> 'draft')
    and (
      private.is_provider()
      or s.property_id in (select private.scope_property_ids('forms.view'))
      or (s.property_id, s.reviewer_id) in (select a.property_id, a.engineer_id from private.scope_assigned('forms.view') a)
      or (s.property_id, s.requested_by) in (select a.property_id, a.engineer_id from private.scope_assigned('forms.view') a)
    )
  union
  select s.id
  from public.form_submissions s
  where s.company_id in (select private.scope_company_ids('forms.view'))
$$;

-- Templates the caller may read: staff with forms.view (any scope) of the property; tenants the enabled templates
-- offered to their company, and the templates of their company's submissions
create or replace function private.visible_form_template_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
  from public.form_templates t
  where t.property_id in (select private.scope_property_ids('forms.view'))
     or t.property_id in (select a.property_id from private.scope_assigned('forms.view') a)
  union
  select t.id
  from private.scope_company_ids('forms.view') as c (company_id)
  join public.tenant_companies tc on tc.id = c.company_id
  join public.form_templates t on t.property_id = tc.property_id
  where t.is_enabled
    and t.archived_at is null
    and (
      t.audience_type = 'all'
      or exists (select 1 from public.form_template_companies x where x.template_id = t.id and x.company_id = c.company_id)
    )
  union
  select s.template_id
  from public.form_submissions s
  where s.company_id in (select private.scope_company_ids('forms.view'))
$$;

revoke all on function private.visible_form_submission_ids() from public, anon;
revoke all on function private.visible_form_template_ids() from public, anon;
grant execute on function private.visible_form_submission_ids() to authenticated, service_role;
grant execute on function private.visible_form_template_ids() to authenticated, service_role;

-- ── Read policies ──────────────────────────────────────────────────────────

drop policy if exists "Audience reads form templates" on public.form_templates;
create policy "Audience reads form templates" on public.form_templates
  for select to authenticated
  using ((select private.is_provider()) or id in (select private.visible_form_template_ids()));

drop policy if exists "Audience reads form template versions" on public.form_template_versions;
create policy "Audience reads form template versions" on public.form_template_versions
  for select to authenticated
  using ((select private.is_provider()) or template_id in (select private.visible_form_template_ids()));

drop policy if exists "Staff read form template companies" on public.form_template_companies;
create policy "Staff read form template companies" on public.form_template_companies
  for select to authenticated
  using ((select private.is_provider()) or property_id in (select private.scope_property_ids('forms.view')));

-- Every submission policy goes through the helper (the Platform Admin included): never a tenant draft
drop policy if exists "Scoped read form submissions" on public.form_submissions;
create policy "Scoped read form submissions" on public.form_submissions
  for select to authenticated
  using (id in (select private.visible_form_submission_ids()));

drop policy if exists "Scoped read form submission revisions" on public.form_submission_revisions;
create policy "Scoped read form submission revisions" on public.form_submission_revisions
  for select to authenticated
  using (submission_id in (select private.visible_form_submission_ids()));

drop policy if exists "Scoped read form submission events" on public.form_submission_events;
create policy "Scoped read form submission events" on public.form_submission_events
  for select to authenticated
  using (submission_id in (select private.visible_form_submission_ids()));

drop policy if exists "Scoped read form submission files" on public.form_submission_files;
create policy "Scoped read form submission files" on public.form_submission_files
  for select to authenticated
  using (submission_id in (select private.visible_form_submission_ids()));

-- ── Control numbers (service role only) ────────────────────────────────────

-- The next control number of a template (1, 2, 3, …), assigned when a form is first submitted
create or replace function public.next_form_control_number(p_template uuid)
returns bigint
language sql
security invoker
set search_path = ''
as $$
  insert into public.form_control_counters as c (template_id, property_id, last_value)
  select t.id, t.property_id, 1 from public.form_templates t where t.id = p_template
  on conflict (template_id) do update set last_value = c.last_value + 1
  returning c.last_value
$$;

-- Continues a paper series: the next number will be at least p_next (never goes back)
create or replace function public.set_form_control_floor(p_template uuid, p_next bigint)
returns bigint
language sql
security invoker
set search_path = ''
as $$
  insert into public.form_control_counters as c (template_id, property_id, last_value)
  select t.id, t.property_id, greatest(p_next - 1, 0) from public.form_templates t where t.id = p_template
  on conflict (template_id) do update set last_value = greatest(c.last_value, excluded.last_value)
  returning c.last_value + 1
$$;

revoke all on function public.next_form_control_number(uuid) from public, anon, authenticated;
revoke all on function public.set_form_control_floor(uuid, bigint) from public, anon, authenticated;
grant execute on function public.next_form_control_number(uuid) to service_role;
grant execute on function public.set_form_control_floor(uuid, bigint) to service_role;

comment on table public.form_submissions is
  'Tenant forms (D38). Staff never see tenant drafts; decisions are conditional updates on the status and revision.';
comment on column public.form_submissions.version_id is
  'The template version the form was filled on: later template changes never alter submitted forms.';
