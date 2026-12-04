-- supabase/tests/rls_check.sql
-- Verifies the permission-driven RLS (migrations 022, 025, 026, 027, 029, 030, 031, 032) against the data in this database. Run it on
-- staging first: paste into the Supabase SQL Editor and run. It changes nothing: everything happens in a
-- transaction that is rolled back. The result lists one row per failed check; an empty result means every check
-- passed.
--
-- Structure checks: every property has exactly one locked Administrator role, grants fit their role's portal and
-- scope, and every active member has a property role.
--
-- For each active member (up to 300) it impersonates that user (role `authenticated` with JWT claims that only
-- include that property) and compares what they can read with their role's grants:
--   * workRequest.view property → every work order of the property; assigned → only work assigned to them;
--     company → only their company's; none → nothing (and nothing at all while a license is blocked)
--   * maintenance data only with maintenance.view, the audit log only with audit.view, other members only with
--     members.view, company contacts only with floors.view (tenants: their own company's)
--   * announcements.view property → every announcement of the property; company → only published announcements
--     whose time has come and whose audience includes their company, never the audience/recipient rows, and no
--     other company's comments unless the property shows them (030)
--   * forms.view property → every form of the property except tenant drafts; assigned → only forms they review or
--     requested; company → only their company's (drafts included); the detail tables follow the form; staff never
--     see template audiences without property scope; control number counters are never readable (031)
--   * units and leases with floors.view; tenants only the units their company leases now, the floors of those
--     units and their own company's leases (032)
--   * nothing of another property, no invitations, no organization rows without org_ids, no Data API writes
-- For each active Org Admin (up to 100) it impersonates them with only `org_ids` in the claims: their organization
-- and its members, no other organization, and every work order of the organization's properties.
-- It also checks that `anon` reads nothing.

begin;

create temp table rls_check_failures (
  member_email text,
  property_id uuid,
  role text,
  check_name text,
  detail text
);

-- The scope a role holds for a permission key (the locked Administrator role: every staff key at property scope)
create function pg_temp.grant_scope(p_role uuid, p_key text)
returns text
language sql
stable
as $$
  select case
    when r.is_locked then (select 'property' from public.permission_keys k where k.key = p_key and 'staff' = any (k.portals))
    else (select g.scope from public.property_role_permissions g where g.role_id = r.id and g.permission_key = p_key)
  end
  from public.property_roles r
  where r.id = p_role
$$;

-- ── Structure ──────────────────────────────────────────────────────────────

insert into rls_check_failures
select null, p.id, 'admin', 'one locked Administrator role',
       format('%s locked roles', (select count(*) from public.property_roles r where r.property_id = p.id and r.is_locked))
from public.properties p
where (select count(*) from public.property_roles r where r.property_id = p.id and r.is_locked) <> 1;

insert into rls_check_failures
select null, r.property_id, r.name, 'grant fits the role',
       format('%s (%s) on a %s role', g.permission_key, g.scope, r.portal)
from public.property_role_permissions g
join public.property_roles r on r.id = g.role_id
join public.permission_keys k on k.key = g.permission_key
where not (r.portal = any (k.portals))
   or not (g.scope = any (k.scopes))
   or (r.portal = 'staff' and g.scope not in ('property', 'assigned'))
   or (r.portal = 'tenant' and g.scope <> 'company')
   or r.is_locked;

-- Units (032): every floor has its whole-floor unit; leases only on active, leasable units; a floor is either
-- leased as a whole or divided, never both
insert into rls_check_failures
select null, f.property_id, null, 'floor has a whole-floor unit', format('%s has %s whole-floor units', f.label, count(u.id))
from public.floors f
left join public.units u on u.floor_id = f.id and u.unit_type = 'whole_floor'
group by f.id, f.property_id, f.label
having count(u.id) <> 1;

insert into rls_check_failures
select null, uo.property_id, null, 'lease on a usable unit', format('open lease on %s unit %s (active: %s)', u.unit_type, u.label, u.is_active)
from public.unit_occupancies uo
join public.units u on u.id = uo.unit_id
where uo.ends_on is null and (not u.is_active or u.unit_type = 'common_area');

insert into rls_check_failures
select null, u.property_id, null, 'floor whole or divided', format('floor %s has an active whole-floor unit and suites', u.floor_id)
from public.units u
where u.unit_type = 'whole_floor' and u.is_active
  and exists (
    select 1 from public.units s
    where s.floor_id = u.floor_id and s.is_active and s.unit_type in ('suite', 'residence')
  );

insert into rls_check_failures
select e.email, e.property_id, null, 'member has a role', 'active member without a property role (no access)'
from public.engineers e
where e.is_active and e.user_id is not null and e.property_role_id is null;

do $$
declare
  m record;
  v_total bigint;
  v_visible bigint;
  v_bad bigint;
  v_failed text[];
  v_view text;
  v_maintenance text;
  v_members text;
  v_audit text;
  v_floors text;
  v_ann text;
  v_ann_total bigint;
  v_forms text;
  v_forms_total bigint;
  v_tables text[] := array[
    'properties', 'sites', 'buildings', 'assets', 'roles', 'engineers', 'ppm_schedules', 'work_orders',
    'checklist_items', 'inventory_items', 'parts_used', 'audit_log', 'invitations', 'work_order_reports',
    'work_order_costings', 'work_order_completion_evidence', 'service_ratings', 'approval_trail',
    'work_order_comments', 'notifications', 'property_monday_integrations', 'work_order_events',
    'floors', 'tenant_companies', 'floor_occupancies',
    'organizations', 'organization_members', 'organization_invitations',
    'permission_keys', 'property_roles', 'property_role_permissions',
    'tenant_company_contacts',
    'announcement_settings', 'announcements', 'announcement_companies', 'announcement_floors',
    'announcement_attachments', 'announcement_recipients', 'announcement_reads', 'announcement_reactions',
    'announcement_comments',
    'form_templates', 'form_template_versions', 'form_template_companies', 'form_submissions',
    'form_submission_revisions', 'form_submission_events', 'form_submission_files', 'form_control_counters',
    'units', 'unit_occupancies'
  ];
  v_table text;
begin
  -- anon: no rows (or no privilege) on every table
  execute 'set local role anon';
  foreach v_table in array v_tables loop
    begin
      execute format('select count(*) from public.%I', v_table) into v_visible;
      if v_visible > 0 then
        execute 'reset role';
        insert into rls_check_failures values (null, null, 'anon', 'anon reads nothing', format('%s rows visible in %s', v_visible, v_table));
        execute 'set local role anon';
      end if;
    exception when insufficient_privilege then
      null; -- expected
    end;
  end loop;
  execute 'reset role';

  for m in
    select
      e.id as engineer_id,
      e.user_id,
      e.email,
      e.property_id,
      pr.id as role_id,
      pr.name as role_name,
      pr.portal,
      case when pr.portal = 'tenant' and coalesce(c.is_active, false) then e.company_id end as company_id,
      (p.license_status <> 'suspended' and (p.license_expires_at is null or p.license_expires_at > now())
        and (o.id is null or (o.license_status <> 'suspended' and (o.license_expires_at is null or o.license_expires_at > now()))))
        as license_ok
    from public.engineers e
    join public.property_roles pr on pr.id = e.property_role_id
    join public.properties p on p.id = e.property_id
    left join public.organizations o on o.id = p.organization_id
    left join public.tenant_companies c on c.id = e.company_id
    where e.user_id is not null and e.is_active
    order by e.property_id, pr.name
    limit 300
  loop
    v_failed := array[]::text[];
    v_view := pg_temp.grant_scope(m.role_id, 'workRequest.view');
    v_maintenance := pg_temp.grant_scope(m.role_id, 'maintenance.view');
    v_members := pg_temp.grant_scope(m.role_id, 'members.view');
    v_audit := pg_temp.grant_scope(m.role_id, 'audit.view');
    v_floors := pg_temp.grant_scope(m.role_id, 'floors.view');
    v_ann := pg_temp.grant_scope(m.role_id, 'announcements.view');
    v_forms := pg_temp.grant_scope(m.role_id, 'forms.view');

    -- Tenant forms the member should see (031), counted as the superuser: staff never see tenant drafts
    select count(*) into v_forms_total
    from public.form_submissions s
    where s.property_id = m.property_id
      and m.license_ok
      and (
        (v_forms = 'property' and (s.origin = 'requested' or s.status <> 'draft'))
        or (v_forms = 'assigned' and (s.origin = 'requested' or s.status <> 'draft')
            and (s.reviewer_id = m.engineer_id or s.requested_by = m.engineer_id))
        or (v_forms = 'company' and m.company_id is not null and s.company_id = m.company_id)
      );

    -- Announcements the member should see, counted as the superuser
    select count(*) into v_ann_total
    from public.announcements a
    where a.property_id = m.property_id
      and m.license_ok
      and (
        v_ann = 'property'
        or (
          v_ann = 'company' and m.company_id is not null
          and a.status = 'published' and a.publish_at <= now()
          and private.announcement_targets_company(a.id, a.audience_type, m.company_id)
        )
      );

    -- Work orders the member should see, counted as the superuser
    select count(*) into v_total
    from public.work_orders w
    where w.property_id = m.property_id
      and m.license_ok
      and (
        v_view = 'property'
        or (v_view = 'assigned' and w.engineer_id = m.engineer_id)
        or (v_view = 'company' and m.company_id is not null and w.company_id = m.company_id)
      );

    perform set_config(
      'request.jwt.claims',
      jsonb_build_object(
        'sub', m.user_id,
        'role', 'authenticated',
        'app_metadata', jsonb_build_object('property_id', m.property_id, 'property_ids', jsonb_build_array(m.property_id))
      )::text,
      true
    );
    execute 'set local role authenticated';

    -- Nothing from other properties
    select count(*) into v_bad from public.work_orders where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property work orders visible: %s', v_bad); end if;
    select count(*) into v_bad from public.engineers where property_id <> m.property_id and user_id is distinct from m.user_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property members visible: %s', v_bad); end if;
    select count(*) into v_bad from public.tenant_companies where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property companies visible: %s', v_bad); end if;
    select count(*) into v_bad from public.floors where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property floors visible: %s', v_bad); end if;
    select count(*) into v_bad from public.tenant_company_contacts where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property company contacts visible: %s', v_bad); end if;
    select count(*) into v_bad from public.property_roles where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property roles visible: %s', v_bad); end if;
    select count(*) into v_bad from public.invitations;
    if v_bad > 0 then v_failed := v_failed || format('invitations visible: %s', v_bad); end if;
    select count(*) into v_bad from public.organization_invitations;
    if v_bad > 0 then v_failed := v_failed || format('organization invitations visible: %s', v_bad); end if;
    -- Property claims alone reach no organization rows (Org Admins are checked below with org_ids)
    select count(*) into v_bad from public.organizations;
    if v_bad > 0 then v_failed := v_failed || format('organizations visible without org_ids: %s', v_bad); end if;
    select count(*) into v_bad from public.organization_members where user_id is distinct from m.user_id;
    if v_bad > 0 then v_failed := v_failed || format('other org members visible without org_ids: %s', v_bad); end if;

    -- Work orders follow workRequest.view
    select count(*) into v_visible from public.work_orders;
    if v_visible <> v_total then
      v_failed := v_failed || format('sees %s work orders, expected %s (workRequest.view: %s, license ok: %s)',
        v_visible, v_total, coalesce(v_view, 'none'), m.license_ok);
    end if;
    if v_view = 'assigned' then
      select count(*) into v_bad from public.work_orders where engineer_id is distinct from m.engineer_id;
      if v_bad > 0 then v_failed := v_failed || format('unassigned work orders visible: %s', v_bad); end if;
    elsif v_view = 'company' then
      select count(*) into v_bad from public.work_orders where company_id is distinct from m.company_id;
      if v_bad > 0 then v_failed := v_failed || format('work orders of other companies visible: %s', v_bad); end if;
    end if;

    -- Maintenance data, audit log and members follow their permissions
    if not (m.license_ok and v_maintenance = 'property') then
      select count(*) into v_bad from public.sites;
      if v_bad > 0 then v_failed := v_failed || format('maintenance data (sites) visible without maintenance.view: %s', v_bad); end if;
    end if;
    if not (m.license_ok and v_audit = 'property') then
      select count(*) into v_bad from public.audit_log;
      if v_bad > 0 then v_failed := v_failed || format('audit log visible without audit.view: %s', v_bad); end if;
    end if;
    -- Announcements (030)
    select count(*) into v_bad from public.announcements where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property announcements visible: %s', v_bad); end if;
    select count(*) into v_visible from public.announcements;
    if v_visible <> v_ann_total then
      v_failed := v_failed || format('sees %s announcements, expected %s (announcements.view: %s)', v_visible, v_ann_total, coalesce(v_ann, 'none'));
    end if;
    if m.portal = 'tenant' then
      select count(*) into v_bad from public.announcements where status <> 'published' or publish_at > now();
      if v_bad > 0 then v_failed := v_failed || format('drafts or scheduled announcements visible to a tenant: %s', v_bad); end if;
      select count(*) into v_bad from public.announcement_companies;
      if v_bad > 0 then v_failed := v_failed || format('announcement audiences visible to a tenant: %s', v_bad); end if;
      select count(*) into v_bad from public.announcement_floors;
      if v_bad > 0 then v_failed := v_failed || format('announcement floor audiences visible to a tenant: %s', v_bad); end if;
      select count(*) into v_bad from public.announcement_recipients;
      if v_bad > 0 then v_failed := v_failed || format('announcement recipients visible to a tenant: %s', v_bad); end if;
      select count(*) into v_bad
      from public.announcement_comments c
      where c.author_company_id is not null
        and c.author_company_id is distinct from m.company_id
        and c.author_engineer_id is distinct from m.engineer_id
        and c.property_id not in (select s.property_id from public.announcement_settings s where s.cross_company_visibility);
      if v_bad > 0 then v_failed := v_failed || format('other companies'' comments visible: %s', v_bad); end if;
      select count(*) into v_bad
      from public.announcement_comments c
      where (c.status <> 'visible' or c.deleted_at is not null) and c.author_engineer_id is distinct from m.engineer_id;
      if v_bad > 0 then v_failed := v_failed || format('moderated or deleted comments of others visible: %s', v_bad); end if;
    elsif not (m.license_ok and v_ann = 'property') then
      select count(*) into v_bad from public.announcement_recipients;
      if v_bad > 0 then v_failed := v_failed || format('announcement recipients visible without announcements.view: %s', v_bad); end if;
      select count(*) into v_bad from public.announcement_comments;
      if v_bad > 0 then v_failed := v_failed || format('announcement comments visible without announcements.view: %s', v_bad); end if;
    end if;

    -- Tenant forms (031)
    select count(*) into v_bad from public.form_submissions where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property forms visible: %s', v_bad); end if;
    select count(*) into v_visible from public.form_submissions;
    if v_visible <> v_forms_total then
      v_failed := v_failed || format('sees %s forms, expected %s (forms.view: %s)', v_visible, v_forms_total, coalesce(v_forms, 'none'));
    end if;
    if m.portal = 'tenant' then
      select count(*) into v_bad from public.form_submissions where company_id is distinct from m.company_id;
      if v_bad > 0 then v_failed := v_failed || format('forms of other companies visible: %s', v_bad); end if;
      select count(*) into v_bad from public.form_template_companies;
      if v_bad > 0 then v_failed := v_failed || format('form template audiences visible to a tenant: %s', v_bad); end if;
    else
      select count(*) into v_bad from public.form_submissions where origin = 'tenant' and status = 'draft';
      if v_bad > 0 then v_failed := v_failed || format('tenant drafts visible to staff: %s', v_bad); end if;
      if v_forms = 'assigned' then
        select count(*) into v_bad from public.form_submissions
        where reviewer_id is distinct from m.engineer_id and requested_by is distinct from m.engineer_id;
        if v_bad > 0 then v_failed := v_failed || format('forms neither reviewed nor requested by the member visible: %s', v_bad); end if;
      end if;
    end if;
    -- The detail tables never show more than their (visible) form
    select count(*) into v_bad from public.form_submission_events e where e.submission_id not in (select s.id from public.form_submissions s);
    if v_bad > 0 then v_failed := v_failed || format('events of hidden forms visible: %s', v_bad); end if;
    select count(*) into v_bad from public.form_submission_files f where f.submission_id not in (select s.id from public.form_submissions s);
    if v_bad > 0 then v_failed := v_failed || format('files of hidden forms visible: %s', v_bad); end if;
    select count(*) into v_bad from public.form_submission_revisions r where r.submission_id not in (select s.id from public.form_submissions s);
    if v_bad > 0 then v_failed := v_failed || format('revisions of hidden forms visible: %s', v_bad); end if;
    select count(*) into v_bad from public.form_templates where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property form templates visible: %s', v_bad); end if;
    if not (m.license_ok and v_forms in ('property', 'assigned', 'company')) then
      select count(*) into v_bad from public.form_templates;
      if v_bad > 0 then v_failed := v_failed || format('form templates visible without forms.view: %s', v_bad); end if;
    end if;
    begin
      select count(*) into v_bad from public.form_control_counters;
      if v_bad > 0 then v_failed := v_failed || format('form control counters visible: %s', v_bad); end if;
    exception when insufficient_privilege then
      null; -- expected
    end;

    -- Units and leases (032): staff with floors.view, tenants only what their company leases now
    select count(*) into v_bad from public.units where property_id <> m.property_id;
    if v_bad > 0 then v_failed := v_failed || format('other-property units visible: %s', v_bad); end if;
    if m.portal = 'tenant' then
      select count(*) into v_bad from public.unit_occupancies where company_id is distinct from m.company_id;
      if v_bad > 0 then v_failed := v_failed || format('leases of other companies visible: %s', v_bad); end if;
      select count(*) into v_bad
      from public.units u
      where not exists (
        select 1 from public.unit_occupancies uo
        where uo.unit_id = u.id and uo.ends_on is null and uo.company_id = m.company_id
      );
      if v_bad > 0 then v_failed := v_failed || format('units not leased by the company visible: %s', v_bad); end if;
      select count(*) into v_bad
      from public.floors f
      where not exists (
        select 1 from public.units u
        join public.unit_occupancies uo on uo.unit_id = u.id and uo.ends_on is null
        where u.floor_id = f.id and uo.company_id = m.company_id
      );
      if v_bad > 0 then v_failed := v_failed || format('floors without a lease of the company visible: %s', v_bad); end if;
    elsif not (m.license_ok and v_floors = 'property') then
      select count(*) into v_bad from public.units;
      if v_bad > 0 then v_failed := v_failed || format('units visible without floors.view: %s', v_bad); end if;
      select count(*) into v_bad from public.unit_occupancies;
      if v_bad > 0 then v_failed := v_failed || format('leases visible without floors.view: %s', v_bad); end if;
    end if;

    -- Company contacts (029): staff with floors.view, tenants only their own company's
    if m.portal = 'tenant' then
      select count(*) into v_bad from public.tenant_company_contacts where company_id is distinct from m.company_id;
      if v_bad > 0 then v_failed := v_failed || format('contacts of other companies visible: %s', v_bad); end if;
    elsif not (m.license_ok and v_floors = 'property') then
      select count(*) into v_bad from public.tenant_company_contacts;
      if v_bad > 0 then v_failed := v_failed || format('company contacts visible without floors.view: %s', v_bad); end if;
    end if;

    if not (m.license_ok and v_members = 'property') then
      select count(*) into v_bad from public.engineers where user_id is distinct from m.user_id;
      if v_bad > 0 then v_failed := v_failed || format('other members visible without members.view: %s', v_bad); end if;
    end if;

    -- No Data API writes
    begin
      execute 'update public.work_orders set notes = notes where false';
      v_failed := v_failed || 'update on work_orders allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'insert into public.audit_log (action) values (''rls-check'')';
      v_failed := v_failed || 'insert on audit_log allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'update public.property_roles set name = name where false';
      v_failed := v_failed || 'update on property_roles allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'update public.tenant_company_contacts set full_name = full_name where false';
      v_failed := v_failed || 'update on tenant_company_contacts allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'update public.announcements set title = title where false';
      v_failed := v_failed || 'update on announcements allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'insert into public.announcement_reactions (announcement_id, property_id, engineer_id, reaction) values (null, null, null, ''like'')';
      v_failed := v_failed || 'insert on announcement_reactions allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'select public.claim_due_announcements(1)';
      v_failed := v_failed || 'claim_due_announcements() callable by authenticated'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'select * from public.tenant_announcement_feed(null, null, false)';
      v_failed := v_failed || 'tenant_announcement_feed() callable by authenticated'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'update public.form_submissions set status = status where false';
      v_failed := v_failed || 'update on form_submissions allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'insert into public.form_submission_events (submission_id, property_id, event_type) values (null, null, ''seen'')';
      v_failed := v_failed || 'insert on form_submission_events allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'select public.next_form_control_number(null)';
      v_failed := v_failed || 'next_form_control_number() callable by authenticated'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'select public.set_form_control_floor(null, 1)';
      v_failed := v_failed || 'set_form_control_floor() callable by authenticated'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'update public.units set label = label where false';
      v_failed := v_failed || 'update on units allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    begin
      execute 'update public.unit_occupancies set ends_on = ends_on where false';
      v_failed := v_failed || 'update on unit_occupancies allowed'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;
    -- The tenant setup runs only through the app (service role)
    begin
      execute 'select public.complete_company_setup(null, null, null, null, null)';
      v_failed := v_failed || 'complete_company_setup() callable by authenticated'::text;
    exception when insufficient_privilege then
      null; -- expected
    end;

    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);

    insert into rls_check_failures
    select m.email, m.property_id, m.role_name, 'member visibility', failure from unnest(v_failed) as failure;
  end loop;

  -- Org Admins: the claims carry only org_ids (no property_ids)
  for m in
    select
      om.user_id,
      om.email,
      om.organization_id,
      (o.license_status <> 'suspended' and (o.license_expires_at is null or o.license_expires_at > now())) as license_ok
    from public.organization_members om
    join public.organizations o on o.id = om.organization_id
    where om.is_active
    order by om.organization_id
    limit 100
  loop
    -- Work orders of the organization's properties whose own license is usable
    select count(*) into v_total
    from public.work_orders w
    join public.properties p on p.id = w.property_id
    where p.organization_id = m.organization_id
      and p.license_status <> 'suspended'
      and (p.license_expires_at is null or p.license_expires_at > now());
    v_failed := array[]::text[];

    perform set_config(
      'request.jwt.claims',
      jsonb_build_object(
        'sub', m.user_id,
        'role', 'authenticated',
        'app_metadata', jsonb_build_object('org_ids', jsonb_build_array(m.organization_id))
      )::text,
      true
    );
    execute 'set local role authenticated';

    select count(*) into v_bad from public.organizations where id <> m.organization_id;
    if v_bad > 0 then v_failed := v_failed || format('other organizations visible: %s', v_bad); end if;
    select count(*) into v_bad
    from public.organization_members
    where organization_id <> m.organization_id and user_id is distinct from m.user_id;
    if v_bad > 0 then v_failed := v_failed || format('members of other organizations visible: %s', v_bad); end if;
    select count(*) into v_bad from public.organization_invitations;
    if v_bad > 0 then v_failed := v_failed || format('organization invitations visible: %s', v_bad); end if;
    select count(*) into v_bad
    from public.work_orders w
    where w.property_id not in (select p.id from public.properties p where p.organization_id = m.organization_id);
    if v_bad > 0 then v_failed := v_failed || format('work orders of other organizations visible: %s', v_bad); end if;

    select count(*) into v_visible from public.organizations where id = m.organization_id;
    if m.license_ok and v_visible <> 1 then v_failed := v_failed || 'own organization not visible'::text; end if;
    if not m.license_ok and v_visible > 0 then v_failed := v_failed || 'license blocked but organization visible'::text; end if;

    select count(*) into v_visible from public.work_orders;
    if m.license_ok and v_visible <> v_total then
      v_failed := v_failed || format('org admin sees %s of %s work orders (missing Administrator rows?)', v_visible, v_total);
    end if;
    if not m.license_ok and v_visible > 0 then
      v_failed := v_failed || format('organization license blocked but %s work orders visible', v_visible);
    end if;

    execute 'reset role';
    perform set_config('request.jwt.claims', '', true);

    insert into rls_check_failures
    select m.email, null::uuid, 'org_admin', 'org admin visibility', failure from unnest(v_failed) as failure;
  end loop;
end $$;

select * from rls_check_failures order by property_id, role, member_email;

rollback;
