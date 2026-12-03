-- 028_report_settings.sql
-- Report Settings (Settings → Report Settings): what each property prints on its service report, the Work Order
-- Request form (lib/work-order-form.ts, web view and PDF).
--
--   report_logo_url          stored URL of the logo (receipts bucket, branding/<property>/<file>); null = no logo
--   report_title             text of the title box; null = "WORK ORDER REQUEST"
--   report_subtitle          line under the header; null = "Maintenance and Engineering Service Report"
--   report_hidden_sections   optional sections left off the form: photos, materials, terms, acknowledgment
--
-- The terms text stays in properties.work_order_terms (018); the letterhead still comes from the Organization
-- Profile with the property's Company Profile as fallback. No new table: the properties read policies cover
-- these columns, and writes go through /api/properties/[slug]/report-settings (property.profile.edit).
--
-- Run BEFORE deploying the app version with Report Settings (it writes these columns; older app versions ignore
-- them). Safe to re-run.

-- ── Preconditions ──────────────────────────────────────────────────────────

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties' and column_name = 'work_order_terms'
  ) then
    raise exception 'Migration 018_work_order_form.sql has not been applied (properties.work_order_terms is missing).';
  end if;
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'my_grants'
  ) then
    raise exception 'Migration 027_permission_rls.sql has not been applied. Apply 026 and 027, then re-run 028.';
  end if;
end $$;

-- ── Columns ────────────────────────────────────────────────────────────────

alter table public.properties add column if not exists report_logo_url text;
alter table public.properties add column if not exists report_title text;
alter table public.properties add column if not exists report_subtitle text;
alter table public.properties add column if not exists report_hidden_sections text[] not null default '{}';

-- Same limits as lib/report-settings.ts
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'properties_report_logo_url_check') then
    alter table public.properties add constraint properties_report_logo_url_check
      check (
        report_logo_url is null
        or (char_length(report_logo_url) <= 1024 and report_logo_url like '%/storage/v1/object/public/receipts/branding/%')
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'properties_report_title_check') then
    alter table public.properties add constraint properties_report_title_check
      check (report_title is null or char_length(report_title) between 1 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'properties_report_subtitle_check') then
    alter table public.properties add constraint properties_report_subtitle_check
      check (report_subtitle is null or char_length(report_subtitle) between 1 and 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'properties_report_hidden_sections_check') then
    alter table public.properties add constraint properties_report_hidden_sections_check
      check (report_hidden_sections <@ array['photos', 'materials', 'terms', 'acknowledgment']::text[]);
  end if;
end $$;

comment on column public.properties.report_logo_url is
  'Service report logo: stored URL in the receipts bucket (branding/<property>/<file>). Null = no logo.';
comment on column public.properties.report_title is
  'Service report title box. Null = WORK ORDER REQUEST.';
comment on column public.properties.report_subtitle is
  'Service report subtitle. Null = Maintenance and Engineering Service Report.';
comment on column public.properties.report_hidden_sections is
  'Optional service report sections left off the form: photos, materials, terms, acknowledgment.';
