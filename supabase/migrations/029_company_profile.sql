-- 029_company_profile.sql
-- Tenant company profiles (Admin Portal → Tenant Companies) and the tenant's mandatory first-time setup (D34).
--
--   tenant_companies          + legal_name, business_type, industry, business_address, main_phone, fax, tin,
--                               company_email, website, other_info, setup_completed_at/by, updated_at.
--                               contact_name/_email/_phone (021) stay the company's primary contact.
--   tenant_company_contacts   authorized representatives and emergency contacts of a company.
--   complete_company_setup()  the tenant's one-time setup in one transaction (service role only).
--
-- A company's profile is complete when it has a name, registered name, business type, business address, main
-- phone, TIN, a primary contact (name, email, phone), at least one authorized representative (name, position,
-- email, phone) and one emergency contact (name, phone) — lib/company-profile.ts. While it is incomplete and
-- setup_completed_at is null, every tenant member of the company must complete it before using the Tenant Portal;
-- afterwards only staff with companies.manage change it.
--
-- No new permission key: staff read companies and contacts with floors.view, tenants their own company.
--
-- Run BEFORE deploying the app version with Tenant Companies (it reads the new columns and table). Then run
-- supabase/tests/rls_check.sql (must return no rows). Safe to re-run.

-- ── Preconditions ──────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('public.tenant_companies') is null then
    raise exception 'Migration 021_floors_companies.sql has not been applied (tenant_companies is missing).';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'my_company_ids'
  ) then
    raise exception 'Migration 027_permission_rls.sql has not been applied. Apply 026 and 027, then re-run 029.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties' and column_name = 'report_logo_url'
  ) then
    raise exception 'Migration 028_report_settings.sql has not been applied. Apply 028, then re-run 029.';
  end if;
end $$;

-- ── Company profile columns ────────────────────────────────────────────────

alter table public.tenant_companies add column if not exists legal_name text;
alter table public.tenant_companies add column if not exists business_type text;
alter table public.tenant_companies add column if not exists industry text;
alter table public.tenant_companies add column if not exists business_address text;
alter table public.tenant_companies add column if not exists main_phone text;
alter table public.tenant_companies add column if not exists fax text;
alter table public.tenant_companies add column if not exists tin text;
alter table public.tenant_companies add column if not exists company_email text;
alter table public.tenant_companies add column if not exists website text;
alter table public.tenant_companies add column if not exists other_info text;
alter table public.tenant_companies add column if not exists setup_completed_at timestamptz;
alter table public.tenant_companies add column if not exists setup_completed_by uuid;
alter table public.tenant_companies add column if not exists updated_at timestamptz not null default now();

-- Same limits as lib/company-profile.ts
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_setup_completed_by_fkey') then
    alter table public.tenant_companies add constraint tenant_companies_setup_completed_by_fkey
      foreign key (setup_completed_by) references public.engineers (id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_legal_name_check') then
    alter table public.tenant_companies add constraint tenant_companies_legal_name_check
      check (legal_name is null or char_length(trim(legal_name)) between 1 and 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_business_type_check') then
    alter table public.tenant_companies add constraint tenant_companies_business_type_check
      check (business_type is null or business_type in (
        'corporation', 'partnership', 'sole_proprietorship', 'cooperative', 'government', 'non_profit',
        'branch_office', 'other'
      ));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_industry_check') then
    alter table public.tenant_companies add constraint tenant_companies_industry_check
      check (industry is null or char_length(industry) <= 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_business_address_check') then
    alter table public.tenant_companies add constraint tenant_companies_business_address_check
      check (business_address is null or char_length(trim(business_address)) between 1 and 400);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_main_phone_check') then
    alter table public.tenant_companies add constraint tenant_companies_main_phone_check
      check (main_phone is null or char_length(trim(main_phone)) between 3 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_fax_check') then
    alter table public.tenant_companies add constraint tenant_companies_fax_check
      check (fax is null or char_length(fax) <= 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_tin_check') then
    -- Stored normalized: 123-456-789 or 123-456-789-000 (branch code of 3 to 5 digits)
    alter table public.tenant_companies add constraint tenant_companies_tin_check
      check (tin is null or tin ~ '^[0-9]{3}-[0-9]{3}-[0-9]{3}(-[0-9]{3,5})?$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_company_email_check') then
    alter table public.tenant_companies add constraint tenant_companies_company_email_check
      check (company_email is null or (char_length(company_email) <= 254 and company_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_website_check') then
    alter table public.tenant_companies add constraint tenant_companies_website_check
      check (website is null or char_length(website) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tenant_companies_other_info_check') then
    alter table public.tenant_companies add constraint tenant_companies_other_info_check
      check (other_info is null or char_length(other_info) <= 2000);
  end if;
end $$;

comment on column public.tenant_companies.legal_name is 'Registered (legal) company name.';
comment on column public.tenant_companies.business_type is
  'corporation | partnership | sole_proprietorship | cooperative | government | non_profit | branch_office | other.';
comment on column public.tenant_companies.tin is 'Taxpayer Identification Number, stored as 123-456-789[-000].';
comment on column public.tenant_companies.contact_name is 'Primary contact (with contact_email and contact_phone).';
comment on column public.tenant_companies.setup_completed_at is
  'When the company profile was first completed (tenant first-time setup, or staff filling every required field). '
  'Null while incomplete: tenant members must complete the setup before using the Tenant Portal (D34).';
comment on column public.tenant_companies.setup_completed_by is 'Member who completed the tenant setup; null when staff completed it.';

-- ── Representatives and emergency contacts ─────────────────────────────────

create table if not exists public.tenant_company_contacts (
  id            uuid primary key default gen_random_uuid(),
  property_id   uuid not null references public.properties (id) on delete cascade,
  company_id    uuid not null,
  kind          text not null check (kind in ('representative', 'emergency')),
  full_name     text not null check (char_length(trim(full_name)) between 1 and 120),
  job_title     text check (job_title is null or char_length(trim(job_title)) between 1 and 120),
  email         text check (email is null or (char_length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  phone         text check (phone is null or char_length(trim(phone)) between 3 and 40),
  relationship  text check (relationship is null or char_length(relationship) <= 80),
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint tenant_company_contacts_company_fkey
    foreign key (company_id, property_id) references public.tenant_companies (id, property_id) on delete cascade,
  -- An authorized representative needs a position, email and phone; an emergency contact needs a phone
  constraint tenant_company_contacts_representative_check
    check (kind <> 'representative' or (job_title is not null and email is not null and phone is not null)),
  constraint tenant_company_contacts_emergency_check
    check (kind <> 'emergency' or phone is not null)
);

create index if not exists idx_tenant_company_contacts_company
  on public.tenant_company_contacts (company_id, kind, sort_order);
create index if not exists idx_tenant_company_contacts_property on public.tenant_company_contacts (property_id);

alter table public.tenant_company_contacts enable row level security;

-- Reads like tenant_companies (027): staff with floors.view, tenants their own company. No Data API writes (D25).
drop policy if exists "Staff and own company read company contacts" on public.tenant_company_contacts;
create policy "Staff and own company read company contacts" on public.tenant_company_contacts
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('floors.view'))
    or company_id in (select private.my_company_ids())
  );

revoke all on public.tenant_company_contacts from anon;
revoke insert, update, delete, truncate, references, trigger on public.tenant_company_contacts from authenticated;

comment on table public.tenant_company_contacts is
  'Authorized representatives and emergency contacts of a tenant company. Written only by the app (service role).';

-- ── Tenant first-time setup ────────────────────────────────────────────────

-- Saves the profile and replaces the contacts in one transaction, only while the setup is still open, so two
-- members of the company submitting at the same time cannot both win. Returns false when it was already done.
-- The app validates the input first (lib/company-profile.ts); the CHECK constraints above are the backstop.
create or replace function public.complete_company_setup(
  p_property uuid,
  p_company uuid,
  p_member uuid,
  p_profile jsonb,
  p_contacts jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.tenant_companies c
  set name = p_profile ->> 'name',
      legal_name = p_profile ->> 'legal_name',
      business_type = p_profile ->> 'business_type',
      industry = p_profile ->> 'industry',
      business_address = p_profile ->> 'business_address',
      main_phone = p_profile ->> 'main_phone',
      fax = p_profile ->> 'fax',
      tin = p_profile ->> 'tin',
      company_email = p_profile ->> 'company_email',
      website = p_profile ->> 'website',
      other_info = p_profile ->> 'other_info',
      contact_name = p_profile ->> 'contact_name',
      contact_email = p_profile ->> 'contact_email',
      contact_phone = p_profile ->> 'contact_phone',
      setup_completed_at = now(),
      setup_completed_by = p_member,
      updated_at = now()
  where c.id = p_company
    and c.property_id = p_property
    and c.is_active
    and c.setup_completed_at is null;

  get diagnostics v_updated = row_count;
  if v_updated = 0 then
    return false;
  end if;

  delete from public.tenant_company_contacts t where t.company_id = p_company and t.property_id = p_property;

  insert into public.tenant_company_contacts
    (property_id, company_id, kind, full_name, job_title, email, phone, relationship, sort_order)
  select p_property, p_company, x.kind, x.full_name, x.job_title, x.email, x.phone, x.relationship,
         coalesce(x.sort_order, 0)
  from jsonb_to_recordset(coalesce(p_contacts, '[]'::jsonb))
    as x (kind text, full_name text, job_title text, email text, phone text, relationship text, sort_order integer);

  return true;
end;
$$;

revoke all on function public.complete_company_setup(uuid, uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.complete_company_setup(uuid, uuid, uuid, jsonb, jsonb) to service_role;
