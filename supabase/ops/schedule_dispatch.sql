-- supabase/ops/schedule_dispatch.sql
-- Schedules the Tenant360 dispatcher (D36): every 5 minutes Supabase calls POST <app>/api/cron/dispatch, which sends
-- out scheduled announcements whose time has come and the pending announcement emails.
--
-- NOT a numbered migration: it holds per-environment values. Run it once per environment (staging, production) in
-- the Supabase SQL Editor, AFTER migration 030 and AFTER deploying the app version with /api/cron/dispatch.
--
-- Before running:
--   1. Generate a secret of at least 32 characters (e.g. `openssl rand -hex 32`) and set it as CRON_SECRET in the app's
--      environment (Vercel → Settings → Environment Variables), then redeploy.
--   2. Store the same secret and the app URL in Supabase Vault (type the values here, run, then remove them — never
--      commit real values):
--        select vault.create_secret('<CRON_SECRET>', 'tenant360_cron_secret');
--        select vault.create_secret('https://<app-host>', 'tenant360_app_url');
--      To change one later: select vault.update_secret(id, '<new value>') with the id from vault.secrets.
--   3. If the deployment uses Vercel Deployment Protection (staging previews), also store a protection bypass token
--      and add the 'x-vercel-protection-bypass' header below, or exempt /api/cron/* from protection.
--
-- Check:    select * from cron.job;  select * from cron.job_run_details order by start_time desc limit 20;
--           select status_code, content from net._http_response order by created desc limit 20;
-- Remove:   select cron.unschedule('tenant360-dispatch'); select cron.unschedule('tenant360-dispatch-cleanup');
--
-- Safe to re-run: cron.schedule() with an existing job name replaces the job.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'tenant360-dispatch',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'tenant360_app_url') || '/api/cron/dispatch',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'tenant360_cron_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $job$
);

-- Keep the scheduler's own logs small: delete run details and HTTP responses older than 7 days, daily at 03:15 UTC
select cron.schedule(
  'tenant360-dispatch-cleanup',
  '15 3 * * *',
  $job$
    delete from cron.job_run_details where end_time < now() - interval '7 days';
    delete from net._http_response where created < now() - interval '7 days';
  $job$
);
