-- 032_units.sql
-- Units and leases (organization rebuild, phase B; D39): Property → Floors → Units → Lease → Tenant company.
--
--   permission_keys      leases.manage (module structure): lease units to tenant companies and end leases
--   units                spaces of a property: suites/residences (leasable), one "whole floor" unit per floor
--                        (leasable while the floor is not split), common areas (requests only, never leased);
--                        floor_id is null for spaces without a floor (a house, the parking, the grounds)
--   unit_occupancies     leases: unit → tenant company, starts_on/ends_on, at most one open lease per unit;
--                        a company may lease several units or every unit of a floor
--   work_orders.unit_id  the unit a request is for (its floor stays in floor_id)
--
-- Backfill (idempotent): every floor gets its whole-floor unit (a permanent trigger does the same for new floors);
-- floor_occupancies are copied to leases of those units; work orders with a floor get its whole-floor unit.
-- floor_occupancies is legacy from here on: the app no longer reads or writes it (dropped in 035).
-- Roles that could manage floors (and so set floor tenants) also get leases.manage, so nobody loses access.
--
-- RLS: staff read units and leases with floors.view; tenants read the units their company leases now, the floors
-- of those units, and their own leases. Announcements to floors reach the companies leasing a unit on them.
--
-- Run BEFORE deploying the app version with units, then supabase/tests/rls_check.sql (must return no rows), and
-- run this file AGAIN right after the app deploy: it copies floor tenants the previous app version set meanwhile.
-- Safe to re-run.

-- ── Preconditions ──────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('public.floor_occupancies') is null then
    raise exception 'Migration 021_floors_companies.sql has not been applied.';
  end if;
  if to_regprocedure('private.scope_property_ids(text)') is null then
    raise exception 'Migration 027_permission_rls.sql has not been applied.';
  end if;
  if to_regclass('public.form_submissions') is null then
    raise exception 'Migration 031_tenant_forms.sql has not been applied. Apply 031, then re-run 032.';
  end if;
end $$;

-- ── Permission catalog ─────────────────────────────────────────────────────

insert into public.permission_keys (key, module, label, portals, scopes, position) values
-- CATALOG:BEGIN
  ('leases.manage', 'structure', 'Lease units', '{staff}', '{property}', 215)
-- CATALOG:END
on conflict (key) do update
  set module = excluded.module,
      label = excluded.label,
      portals = excluded.portals,
      scopes = excluded.scopes,
      position = excluded.position;

-- Setting a floor's tenant was part of floors.manage: roles holding it keep that power as leases.manage.
-- (No default role changes: only the Administrator manages floors by default, and it holds every key.)
insert into public.property_role_permissions (role_id, property_id, permission_key, scope)
select rp.role_id, rp.property_id, 'leases.manage', 'property'
from public.property_role_permissions rp
where rp.permission_key = 'floors.manage'
on conflict do nothing;

-- ── Units ──────────────────────────────────────────────────────────────────

create table if not exists public.units (
  id           uuid primary key default gen_random_uuid(),
  property_id  uuid not null references public.properties (id) on delete cascade,
  floor_id     uuid,
  label        text not null check (length(trim(label)) between 1 and 60),
  unit_type    text not null default 'suite' check (unit_type in ('suite', 'whole_floor', 'residence', 'common_area')),
  area_sqm     numeric(10, 2) check (area_sqm is null or area_sqm > 0),
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, property_id),
  foreign key (floor_id, property_id) references public.floors (id, property_id) on delete cascade,
  constraint units_whole_floor_has_floor check (unit_type <> 'whole_floor' or floor_id is not null)
);

-- Labels are unique among the active units of a floor (or among the property's units without a floor)
create unique index if not exists units_active_label_unique
  on public.units (property_id, coalesce(floor_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(label))
  where is_active;
-- One whole-floor unit per floor, ever (it is retired while the floor is split into suites, then restored)
create unique index if not exists units_one_whole_floor on public.units (floor_id) where unit_type = 'whole_floor';
create index if not exists idx_units_property on public.units (property_id, floor_id, sort_order);

alter table public.units enable row level security;

-- ── Leases ─────────────────────────────────────────────────────────────────

create table if not exists public.unit_occupancies (
  id                         uuid primary key default gen_random_uuid(),
  property_id                uuid not null references public.properties (id) on delete cascade,
  unit_id                    uuid not null,
  company_id                 uuid not null,
  starts_on                  date not null default current_date,
  ends_on                    date,
  created_by                 uuid references public.engineers (id) on delete set null,
  ended_by                   uuid references public.engineers (id) on delete set null,
  created_at                 timestamptz not null default now(),
  -- The floor_occupancies row a lease was copied from (backfill; re-runs skip it)
  source_floor_occupancy_id  uuid,
  check (ends_on is null or ends_on >= starts_on),
  constraint unit_occupancies_source_unique unique (source_floor_occupancy_id),
  foreign key (unit_id, property_id) references public.units (id, property_id) on delete cascade,
  foreign key (company_id, property_id) references public.tenant_companies (id, property_id) on delete cascade
);

-- One open lease per unit
create unique index if not exists unit_occupancies_one_current on public.unit_occupancies (unit_id) where ends_on is null;
create index if not exists idx_unit_occupancies_company on public.unit_occupancies (company_id) where ends_on is null;
create index if not exists idx_unit_occupancies_property on public.unit_occupancies (property_id);

alter table public.unit_occupancies enable row level security;

-- ── Work orders: the unit of a request ─────────────────────────────────────

alter table public.work_orders add column if not exists unit_id uuid;

do $$
declare
  set_null_unit text := case when current_setting('server_version_num')::int >= 150000
    then 'on delete set null (unit_id)' else '' end;
begin
  if not exists (select 1 from pg_constraint where conname = 'work_orders_unit_same_property_fkey') then
    execute 'alter table public.work_orders add constraint work_orders_unit_same_property_fkey '
      || 'foreign key (unit_id, property_id) references public.units (id, property_id) ' || set_null_unit;
  end if;
end $$;

create index if not exists idx_work_orders_unit on public.work_orders (unit_id) where unit_id is not null;

-- No Data API writes (D25)
revoke all on public.units, public.unit_occupancies from anon;
revoke insert, update, delete, truncate, references, trigger on public.units, public.unit_occupancies from authenticated;

-- ── Every floor has a whole-floor unit (permanent trigger) ─────────────────

create or replace function private.create_whole_floor_unit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.units (property_id, floor_id, label, unit_type, sort_order)
  values (new.property_id, new.id, 'Whole floor', 'whole_floor', 0)
  on conflict do nothing;
  return new;
end;
$$;

revoke all on function private.create_whole_floor_unit() from public, anon, authenticated;

drop trigger if exists floors_whole_floor_unit on public.floors;
create trigger floors_whole_floor_unit
  after insert on public.floors
  for each row execute function private.create_whole_floor_unit();

-- ── Backfill (idempotent; re-run after the app deploy) ─────────────────────

do $$
declare
  created_units integer;
  copied integer;
  ended integer;
  linked integer;
  skipped integer;
begin
  -- 1. A whole-floor unit for every floor
  insert into public.units (property_id, floor_id, label, unit_type, sort_order)
  select f.property_id, f.id, 'Whole floor', 'whole_floor', 0
  from public.floors f
  where not exists (select 1 from public.units u where u.floor_id = f.id and u.unit_type = 'whole_floor');
  get diagnostics created_units = row_count;

  -- 2. Floor tenants become leases of the floor's whole-floor unit. An open occupancy is copied only while that
  --    unit is in use and has no open lease (the new app may have split the floor or leased it meanwhile).
  insert into public.unit_occupancies (property_id, unit_id, company_id, starts_on, ends_on, created_at, source_floor_occupancy_id)
  select fo.property_id, u.id, fo.company_id, fo.starts_on, fo.ends_on, fo.created_at, fo.id
  from public.floor_occupancies fo
  join public.units u on u.floor_id = fo.floor_id and u.unit_type = 'whole_floor'
  where fo.ends_on is not null
     or (u.is_active and not exists (select 1 from public.unit_occupancies x where x.unit_id = u.id and x.ends_on is null))
  on conflict (source_floor_occupancy_id) do nothing;
  get diagnostics copied = row_count;

  select count(*) into skipped
  from public.floor_occupancies fo
  where fo.ends_on is null
    and not exists (select 1 from public.unit_occupancies uo where uo.source_floor_occupancy_id = fo.id);

  -- 3. Floor tenants the previous app removed after an earlier run: end the copied lease too
  update public.unit_occupancies uo
  set ends_on = greatest(fo.ends_on, uo.starts_on)
  from public.floor_occupancies fo
  where uo.source_floor_occupancy_id = fo.id
    and uo.ends_on is null
    and fo.ends_on is not null;
  get diagnostics ended = row_count;

  -- 4. Work orders with a floor and no unit: the floor's whole-floor unit
  update public.work_orders w
  set unit_id = u.id
  from public.units u
  where w.unit_id is null
    and w.floor_id is not null
    and u.floor_id = w.floor_id
    and u.unit_type = 'whole_floor';
  get diagnostics linked = row_count;

  raise notice '032 backfill: % whole-floor units created, % floor tenants copied to leases, % leases ended, % work orders linked to a unit',
    created_units, copied, ended, linked;
  if skipped > 0 then
    raise notice '032: % current floor tenants were not copied (their floor is split into units or already leased); lease the units on Floors & Units', skipped;
  end if;
end $$;

comment on table public.floor_occupancies is
  'Legacy (021): floor tenants before units. Copied to unit_occupancies by 032; no longer read or written by the app.';
comment on table public.unit_occupancies is
  'Leases (D39): a unit leased to a tenant company. At most one open lease (ends_on is null) per unit.';
comment on column public.work_orders.unit_id is
  'The unit the request is for (D39); set server-side from the company''s leases or the property''s common areas.';

-- ── Visibility helpers ─────────────────────────────────────────────────────

-- Units the caller's tenant company leases now
create or replace function private.my_leased_unit_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select uo.unit_id
  from public.unit_occupancies uo
  where uo.ends_on is null
    and uo.company_id in (select private.my_company_ids())
$$;

-- Floors of the units the caller's tenant company leases now
create or replace function private.my_leased_floor_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct u.floor_id
  from public.units u
  where u.floor_id is not null
    and u.id in (select private.my_leased_unit_ids())
$$;

revoke all on function private.my_leased_unit_ids() from public, anon;
revoke all on function private.my_leased_floor_ids() from public, anon;
grant execute on function private.my_leased_unit_ids() to authenticated, service_role;
grant execute on function private.my_leased_floor_ids() to authenticated, service_role;

-- Announcements to floors reach the companies that lease a unit on one of those floors now (replaces 030)
create or replace function private.announcement_targets_company(p_announcement uuid, p_audience text, p_company uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_audience
    when 'all' then true
    when 'companies' then exists (
      select 1 from public.announcement_companies ac
      where ac.announcement_id = p_announcement and ac.company_id = p_company
    )
    when 'floors' then exists (
      select 1
      from public.announcement_floors af
      join public.units u on u.floor_id = af.floor_id and u.is_active
      join public.unit_occupancies uo on uo.unit_id = u.id and uo.ends_on is null
      where af.announcement_id = p_announcement and uo.company_id = p_company
    )
    else false
  end
$$;

-- ── Read policies ──────────────────────────────────────────────────────────

drop policy if exists "Staff and leasing company read units" on public.units;
create policy "Staff and leasing company read units" on public.units
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('floors.view'))
    or id in (select private.my_leased_unit_ids())
  );

drop policy if exists "Staff and own company read leases" on public.unit_occupancies;
create policy "Staff and own company read leases" on public.unit_occupancies
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('floors.view'))
    or company_id in (select private.my_company_ids())
  );

-- Floors: staff with floors.view; tenants the floors of the units they lease (replaces 027, which read floor_occupancies)
drop policy if exists "Staff and own company read floors" on public.floors;
create policy "Staff and own company read floors" on public.floors
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('floors.view'))
    or id in (select private.my_leased_floor_ids())
  );
