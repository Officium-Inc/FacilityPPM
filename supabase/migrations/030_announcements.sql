-- 030_announcements.sql
-- Announcements (Admin Portal → Announcements, Settings → Announcement Settings) and the Tenant Portal Home feed
-- (D35, D36, D37).
--
--   permission_keys            announcements.view / .manage / .engage / .moderate (module communications)
--   seed_property_roles()      default roles of new properties include them (TEMPLATES block, full list)
--   backfill                   existing properties' default roles get the new defaults (BACKFILL block)
--   announcement_settings      per-property engagement settings (modes, reactions, comments, visibility, notices)
--   announcements              title, rich text body (Tiptap JSON), status, schedule, pin, audience, channels
--   announcement_companies/_floors   audience targets (floors resolve to their current companies, live)
--   announcement_attachments   images and files (receipts bucket, announcements/<property>/<announcement>/…)
--   announcement_recipients    audience snapshot at dispatch: bell / email delivery and the readership denominator
--   announcement_reads / _reactions / _comments   readership and engagement
--   notifications.dedupe_key   one notification per (member, event)
--   claim_due_announcements(), claim_announcement_emails(), tenant_announcement_feed()   service role only
--
-- A published announcement is visible to its audience once publish_at has passed (RLS and the feed filter on
-- now()), so scheduled posts never wait for the scheduler; /api/cron/dispatch only sends their notifications
-- and emails (supabase/ops/schedule_dispatch.sql).
--
-- Run BEFORE deploying the app version with Announcements, then supabase/tests/rls_check.sql (must return no
-- rows). Safe to re-run.

-- ── Preconditions ──────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('public.tenant_company_contacts') is null then
    raise exception 'Migration 029_company_profile.sql has not been applied. Apply 029, then re-run 030.';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'seed_property_roles'
  ) then
    raise exception 'Migration 026_property_roles.sql has not been applied. Apply 026 to 029, then re-run 030.';
  end if;
end $$;

-- ── Permission catalog ─────────────────────────────────────────────────────

insert into public.permission_keys (key, module, label, portals, scopes, position) values
-- CATALOG:BEGIN
  ('announcements.view', 'communications', 'View announcements', '{staff,tenant}', '{property,company}', 600),
  ('announcements.manage', 'communications', 'Manage announcements', '{staff}', '{property}', 610),
  ('announcements.engage', 'communications', 'React and comment', '{staff,tenant}', '{property,company}', 620),
  ('announcements.moderate', 'communications', 'Moderate comments', '{staff}', '{property}', 630)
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
    ('service_group', 'workRequest.view', 'assigned'),
    ('service_group', 'workRequest.inspect', 'assigned'),
    ('service_group', 'workRequest.execute', 'assigned'),
    ('service_group', 'workRequest.comment', 'assigned'),
    ('tenant', 'workRequest.view', 'company'),
    ('tenant', 'workRequest.submit', 'company'),
    ('tenant', 'workRequest.cancel', 'company'),
    ('tenant', 'workRequest.approve', 'company'),
    ('tenant', 'workRequest.comment', 'company'),
    ('tenant', 'announcements.view', 'company'),
    ('tenant', 'announcements.engage', 'company')
-- TEMPLATES:END
  ) as t (system_key, permission_key, scope) on t.system_key = r.system_key
  where r.property_id = target
  on conflict do nothing;

  update public.properties set roles_seeded_at = now() where id = target;
end $$;

revoke all on function private.seed_property_roles(uuid) from public, anon, authenticated;
grant execute on function private.seed_property_roles(uuid) to service_role;

-- ── Existing properties: the new defaults on their default roles (D37) ─────
-- Only keys of the new module are added, to roles that still exist; nothing else of a customized role changes.

insert into public.property_role_permissions (role_id, property_id, permission_key, scope)
select r.id, r.property_id, t.permission_key, t.scope
from public.property_roles r
join (values
-- BACKFILL:BEGIN
  ('property_manager', 'announcements.view', 'property'),
  ('property_manager', 'announcements.manage', 'property'),
  ('property_manager', 'announcements.engage', 'property'),
  ('property_manager', 'announcements.moderate', 'property'),
  ('head_engineer', 'announcements.view', 'property'),
  ('tenant', 'announcements.view', 'company'),
  ('tenant', 'announcements.engage', 'company')
-- BACKFILL:END
) as t (system_key, permission_key, scope) on t.system_key = r.system_key
on conflict do nothing;

-- ── Settings ───────────────────────────────────────────────────────────────

create table if not exists public.announcement_settings (
  property_id               uuid primary key references public.properties (id) on delete cascade,
  default_mode              text not null default 'full'
                              check (default_mode in ('read_only', 'reactions', 'comments', 'full')),
  reactions_enabled         boolean not null default true,
  comments_enabled          boolean not null default true,
  reaction_types            text[] not null default array['like', 'love', 'celebrate', 'insightful', 'support']::text[],
  replies_enabled           boolean not null default true,
  edit_own_comments         boolean not null default true,
  delete_own_comments       boolean not null default true,
  moderation_enabled        boolean not null default true,
  cross_company_visibility  boolean not null default false,
  notify_tenants_on_publish boolean not null default true,
  notify_on_reply           boolean not null default true,
  notify_staff_on_comment   boolean not null default true,
  updated_at                timestamptz not null default now(),
  updated_by                uuid references public.engineers (id) on delete set null,
  constraint announcement_settings_reaction_types_check check (
    cardinality(reaction_types) between 1 and 6
    and reaction_types <@ array['like', 'love', 'celebrate', 'insightful', 'support', 'thanks']::text[]
  )
);

alter table public.announcement_settings enable row level security;

-- ── Announcements ──────────────────────────────────────────────────────────

create table if not exists public.announcements (
  id                   uuid primary key default gen_random_uuid(),
  property_id          uuid not null references public.properties (id) on delete cascade,
  title                text not null check (char_length(trim(title)) between 1 and 200),
  -- Tiptap JSON, validated by the app (lib/rich-text/schema.ts); never HTML
  body                 jsonb not null default '{"type": "doc", "content": []}'::jsonb
                         check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 262144),
  body_text            text not null default '' check (char_length(body_text) <= 40000),
  -- "Scheduled" = published with publish_at in the future (derived)
  status               text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  publish_at           timestamptz,
  pinned               boolean not null default false,
  pinned_at            timestamptz,
  audience_type        text not null default 'all' check (audience_type in ('all', 'companies', 'floors')),
  channels             text not null default 'portal' check (channels in ('portal', 'email', 'both')),
  -- Null = the property's default mode (announcement_settings.default_mode)
  engagement_mode      text check (engagement_mode is null or engagement_mode in ('read_only', 'reactions', 'comments', 'full')),
  author_name          text check (author_name is null or char_length(author_name) <= 120),
  dispatch_claimed_at  timestamptz,
  dispatched_at        timestamptz,
  edited_at            timestamptz,
  archived_at          timestamptz,
  created_by           uuid references public.engineers (id) on delete set null,
  published_by         uuid references public.engineers (id) on delete set null,
  updated_by           uuid references public.engineers (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint announcements_publish_at_check check (status = 'draft' or publish_at is not null),
  unique (id, property_id)
);

create index if not exists idx_announcements_property_status on public.announcements (property_id, status, publish_at desc);
create index if not exists idx_announcements_due
  on public.announcements (publish_at) where status = 'published' and dispatched_at is null;

alter table public.announcements enable row level security;

create table if not exists public.announcement_companies (
  announcement_id  uuid not null,
  property_id      uuid not null,
  company_id       uuid not null,
  primary key (announcement_id, company_id),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade,
  foreign key (company_id, property_id) references public.tenant_companies (id, property_id) on delete cascade
);
create index if not exists idx_announcement_companies_company on public.announcement_companies (company_id);
alter table public.announcement_companies enable row level security;

create table if not exists public.announcement_floors (
  announcement_id  uuid not null,
  property_id      uuid not null,
  floor_id         uuid not null,
  primary key (announcement_id, floor_id),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade,
  foreign key (floor_id, property_id) references public.floors (id, property_id) on delete cascade
);
create index if not exists idx_announcement_floors_floor on public.announcement_floors (floor_id);
alter table public.announcement_floors enable row level security;

create table if not exists public.announcement_attachments (
  id               uuid primary key default gen_random_uuid(),
  announcement_id  uuid not null,
  property_id      uuid not null,
  kind             text not null check (kind in ('image', 'attachment')),
  file_url         text not null check (
                     char_length(file_url) <= 1024 and file_url like '%/storage/v1/object/public/receipts/announcements/%'
                   ),
  file_name        text not null check (char_length(trim(file_name)) between 1 and 255),
  mime_type        text not null check (char_length(mime_type) <= 120),
  size_bytes       bigint not null check (size_bytes >= 0),
  sort_order       integer not null default 0,
  created_by       uuid references public.engineers (id) on delete set null,
  created_at       timestamptz not null default now(),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade
);
create index if not exists idx_announcement_attachments_announcement on public.announcement_attachments (announcement_id, sort_order);
alter table public.announcement_attachments enable row level security;

create table if not exists public.announcement_recipients (
  announcement_id   uuid not null,
  property_id       uuid not null,
  engineer_id       uuid not null references public.engineers (id) on delete cascade,
  company_id        uuid,
  email             text,
  email_wanted      boolean not null default false,
  notified_at       timestamptz,
  email_claimed_at  timestamptz,
  email_attempts    integer not null default 0 check (email_attempts >= 0),
  emailed_at        timestamptz,
  email_error       text check (email_error is null or char_length(email_error) <= 500),
  created_at        timestamptz not null default now(),
  primary key (announcement_id, engineer_id),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade
);
create index if not exists idx_announcement_recipients_email_due
  on public.announcement_recipients (created_at) where email_wanted and emailed_at is null;
alter table public.announcement_recipients enable row level security;

create table if not exists public.announcement_reads (
  announcement_id  uuid not null,
  property_id      uuid not null,
  engineer_id      uuid not null references public.engineers (id) on delete cascade,
  company_id       uuid,
  first_read_at    timestamptz not null default now(),
  last_read_at     timestamptz not null default now(),
  primary key (announcement_id, engineer_id),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade
);
create index if not exists idx_announcement_reads_engineer on public.announcement_reads (engineer_id);
alter table public.announcement_reads enable row level security;

create table if not exists public.announcement_reactions (
  announcement_id  uuid not null,
  property_id      uuid not null,
  engineer_id      uuid not null references public.engineers (id) on delete cascade,
  company_id       uuid,
  reaction         text not null check (reaction in ('like', 'love', 'celebrate', 'insightful', 'support', 'thanks')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- One reaction per member and announcement (changing it replaces it)
  primary key (announcement_id, engineer_id),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade
);
alter table public.announcement_reactions enable row level security;

create table if not exists public.announcement_comments (
  id                  uuid primary key default gen_random_uuid(),
  announcement_id     uuid not null,
  property_id         uuid not null,
  -- Replies are one level deep (enforced by the app)
  parent_id           uuid references public.announcement_comments (id) on delete cascade,
  author_engineer_id  uuid references public.engineers (id) on delete set null,
  -- The author's company; null for staff, who reply as the property management office
  author_company_id   uuid,
  author_name         text not null check (char_length(trim(author_name)) between 1 and 120),
  body                text not null check (char_length(trim(body)) between 1 and 2000),
  status              text not null default 'visible' check (status in ('visible', 'hidden', 'removed')),
  moderated_by        uuid references public.engineers (id) on delete set null,
  moderated_at        timestamptz,
  moderation_reason   text check (moderation_reason is null or char_length(moderation_reason) <= 500),
  edited_at           timestamptz,
  deleted_at          timestamptz,
  created_at          timestamptz not null default now(),
  foreign key (announcement_id, property_id) references public.announcements (id, property_id) on delete cascade
);
create index if not exists idx_announcement_comments_announcement on public.announcement_comments (announcement_id, created_at);
alter table public.announcement_comments enable row level security;

-- No Data API writes (D25)
revoke all on public.announcement_settings, public.announcements, public.announcement_companies,
  public.announcement_floors, public.announcement_attachments, public.announcement_recipients,
  public.announcement_reads, public.announcement_reactions, public.announcement_comments from anon;
revoke insert, update, delete, truncate, references, trigger on public.announcement_settings, public.announcements,
  public.announcement_companies, public.announcement_floors, public.announcement_attachments,
  public.announcement_recipients, public.announcement_reads, public.announcement_reactions,
  public.announcement_comments from authenticated;

-- ── Notifications: one per member and event (D36) ──────────────────────────

alter table public.notifications add column if not exists dedupe_key text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_dedupe_key_check') then
    alter table public.notifications add constraint notifications_dedupe_key_check
      check (dedupe_key is null or char_length(dedupe_key) <= 200);
  end if;
  -- A plain unique constraint (NULLs stay distinct) so the app can upsert with on conflict (engineer_id, dedupe_key)
  if not exists (select 1 from pg_constraint where conname = 'notifications_engineer_dedupe_key') then
    alter table public.notifications add constraint notifications_engineer_dedupe_key unique (engineer_id, dedupe_key);
  end if;
end $$;

-- ── Storage: announcement attachments may be office documents ──────────────

update storage.buckets
set allowed_mime_types = array[
      'image/webp', 'image/jpeg', 'image/png', 'image/gif', 'image/avif',
      'video/mp4', 'video/webm', 'video/quicktime', 'video/mpeg',
      'application/pdf',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
where id = 'receipts';

-- ── Visibility helpers (security definer: policies call them without recursing) ──

-- Whether an announcement's audience includes a company (floors: companies on those floors now)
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
      join public.floor_occupancies fo on fo.floor_id = af.floor_id and fo.ends_on is null
      where af.announcement_id = p_announcement and fo.company_id = p_company
    )
    else false
  end
$$;

-- Announcements the caller may read: staff with announcements.view see every announcement of the property;
-- tenants see published announcements whose time has come and whose audience includes their company
create or replace function private.visible_announcement_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select a.id
  from public.announcements a
  where a.property_id in (select private.scope_property_ids('announcements.view'))
  union
  select a.id
  from private.scope_company_ids('announcements.view') as c (company_id)
  join public.tenant_companies tc on tc.id = c.company_id
  join public.announcements a on a.property_id = tc.property_id
  where a.status = 'published'
    and a.publish_at <= now()
    and private.announcement_targets_company(a.id, a.audience_type, c.company_id)
$$;

-- Properties whose tenants see other companies' comments and reactions
create or replace function private.cross_company_property_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.property_id from public.announcement_settings s where s.cross_company_visibility
$$;

revoke all on function private.announcement_targets_company(uuid, text, uuid) from public, anon;
revoke all on function private.visible_announcement_ids() from public, anon;
revoke all on function private.cross_company_property_ids() from public, anon;
grant execute on function private.announcement_targets_company(uuid, text, uuid) to authenticated, service_role;
grant execute on function private.visible_announcement_ids() to authenticated, service_role;
grant execute on function private.cross_company_property_ids() to authenticated, service_role;

-- ── Read policies ──────────────────────────────────────────────────────────

drop policy if exists "Members read announcement settings" on public.announcement_settings;
create policy "Members read announcement settings" on public.announcement_settings
  for select to authenticated
  using ((select private.is_provider()) or property_id in (select private.member_property_ids()));

drop policy if exists "Audience reads announcements" on public.announcements;
create policy "Audience reads announcements" on public.announcements
  for select to authenticated
  using ((select private.is_provider()) or id in (select private.visible_announcement_ids()));

drop policy if exists "Audience reads announcement attachments" on public.announcement_attachments;
create policy "Audience reads announcement attachments" on public.announcement_attachments
  for select to authenticated
  using ((select private.is_provider()) or announcement_id in (select private.visible_announcement_ids()));

-- Targeting and delivery are staff information
drop policy if exists "Staff read announcement companies" on public.announcement_companies;
create policy "Staff read announcement companies" on public.announcement_companies
  for select to authenticated
  using ((select private.is_provider()) or property_id in (select private.scope_property_ids('announcements.view')));

drop policy if exists "Staff read announcement floors" on public.announcement_floors;
create policy "Staff read announcement floors" on public.announcement_floors
  for select to authenticated
  using ((select private.is_provider()) or property_id in (select private.scope_property_ids('announcements.view')));

drop policy if exists "Staff read announcement recipients" on public.announcement_recipients;
create policy "Staff read announcement recipients" on public.announcement_recipients
  for select to authenticated
  using ((select private.is_provider()) or property_id in (select private.scope_property_ids('announcements.view')));

drop policy if exists "Staff and own reads" on public.announcement_reads;
create policy "Staff and own reads" on public.announcement_reads
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('announcements.view'))
    or engineer_id in (select private.my_engineer_ids())
  );

drop policy if exists "Audience reads reactions" on public.announcement_reactions;
create policy "Audience reads reactions" on public.announcement_reactions
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('announcements.view'))
    or (
      announcement_id in (select private.visible_announcement_ids())
      and (
        company_id in (select private.my_company_ids())
        or property_id in (select private.cross_company_property_ids())
      )
    )
  );

drop policy if exists "Audience reads comments" on public.announcement_comments;
create policy "Audience reads comments" on public.announcement_comments
  for select to authenticated
  using (
    (select private.is_provider())
    or property_id in (select private.scope_property_ids('announcements.view'))
    or (
      announcement_id in (select private.visible_announcement_ids())
      and (
        author_engineer_id in (select private.my_engineer_ids())
        or (
          status = 'visible'
          and deleted_at is null
          and (
            author_company_id is null
            or author_company_id in (select private.my_company_ids())
            or property_id in (select private.cross_company_property_ids())
          )
        )
      )
    )
  );

-- ── Server functions (service role only) ───────────────────────────────────

-- Claims published announcements whose notifications and emails have not gone out (cron and publish-now).
-- A claim older than p_stale is taken over (the earlier run died).
create or replace function public.claim_due_announcements(p_limit integer default 20, p_stale interval default interval '15 minutes')
returns table (id uuid, property_id uuid)
language sql
security invoker
set search_path = ''
as $$
  update public.announcements a
  set dispatch_claimed_at = now()
  where a.id in (
    select d.id
    from public.announcements d
    where d.status = 'published'
      and d.publish_at <= now()
      and d.dispatched_at is null
      and (d.dispatch_claimed_at is null or d.dispatch_claimed_at < now() - p_stale)
    order by d.publish_at
    limit greatest(1, least(p_limit, 100))
    for update skip locked
  )
  returning a.id, a.property_id
$$;

-- Claims recipients still waiting for the announcement email (at most 3 attempts each)
create or replace function public.claim_announcement_emails(p_limit integer default 200)
returns table (announcement_id uuid, engineer_id uuid, email text)
language sql
security invoker
set search_path = ''
as $$
  update public.announcement_recipients r
  set email_claimed_at = now(),
      email_attempts = r.email_attempts + 1
  where (r.announcement_id, r.engineer_id) in (
    select x.announcement_id, x.engineer_id
    from public.announcement_recipients x
    join public.announcements a on a.id = x.announcement_id
    where x.email_wanted
      and x.emailed_at is null
      and x.email is not null
      and x.email_attempts < 3
      and (x.email_claimed_at is null or x.email_claimed_at < now() - interval '15 minutes')
      and a.status = 'published'
    order by x.created_at
    limit greatest(1, least(p_limit, 500))
    for update of x skip locked
  )
  returning r.announcement_id, r.engineer_id, r.email
$$;

-- One page of a tenant company's feed: pinned posts (p_pinned) or the others, newest first (keyset paging)
create or replace function public.tenant_announcement_feed(
  p_property uuid,
  p_company uuid,
  p_pinned boolean,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 10
)
returns setof public.announcements
language sql
stable
security invoker
set search_path = ''
as $$
  select a.*
  from public.announcements a
  where a.property_id = p_property
    and a.status = 'published'
    and a.publish_at <= now()
    and a.pinned = p_pinned
    and private.announcement_targets_company(a.id, a.audience_type, p_company)
    and (
      p_before is null
      or (a.publish_at, a.id) < (p_before, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    )
  order by a.pinned_at desc nulls last, a.publish_at desc, a.id desc
  limit greatest(1, least(p_limit, 50))
$$;

revoke all on function public.claim_due_announcements(integer, interval) from public, anon, authenticated;
revoke all on function public.claim_announcement_emails(integer) from public, anon, authenticated;
revoke all on function public.tenant_announcement_feed(uuid, uuid, boolean, timestamptz, uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_due_announcements(integer, interval) to service_role;
grant execute on function public.claim_announcement_emails(integer) to service_role;
grant execute on function public.tenant_announcement_feed(uuid, uuid, boolean, timestamptz, uuid, integer) to service_role;

comment on table public.announcements is
  'Announcements of a property (D35). Visible to the audience once published and publish_at has passed; written only by the app.';
comment on column public.announcements.dispatched_at is
  'When bell notifications were created and email recipients recorded (publish-now or /api/cron/dispatch).';
comment on table public.announcement_recipients is
  'Audience snapshot taken when the announcement was dispatched: delivery state and the readership denominator.';
