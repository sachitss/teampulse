-- 0030  Open the monitoring recording window to 24/7, all days (PEACE, 2026-12-26)
-- =============================================================================
-- Some of the team work flexible / home-office hours, so time must be recordable
-- round the clock rather than only 07:00-19:00, Sunday-Friday.
--
-- Both sides read the recording window from the latest row of public.policies:
--   * the Windows agent, via GET /agent/v1/policy (work_schedule.windows), and
--   * the timesheet/autostop clamp functions app.work_window_start/.work_window_end.
-- So this single change opens recording AND time-crediting on every platform
-- (Windows agent, and the Android/iOS/web timesheet views that read the same data).
--
-- The weekly day off is governed separately by org_settings.weekly_holidays (= {6},
-- Saturday) and is NOT touched here, so payroll working-day counts are unchanged —
-- home-office work done on a Saturday is simply recorded as worked time.
--
-- policies is append-only (block_mutation trigger), so we INSERT a new version. The
-- auto-incremented version makes each agent re-fetch the policy on its next heartbeat.
-- Idempotent: inserts only when the latest policy's window is not already open.
-- =============================================================================

insert into public.policies (settings, note)
select
  jsonb_set(jsonb_set(jsonb_set(
    settings,
    '{monitoring,work_schedule,windows,0,days}',  '["sun","mon","tue","wed","thu","fri","sat"]'::jsonb, true),
    '{monitoring,work_schedule,windows,0,start}', '"00:00:00"'::jsonb, true),
    '{monitoring,work_schedule,windows,0,end}',   '"23:59:59"'::jsonb, true),
  'Recording window opened to 24/7, all days (flexible / home-office hours)'
from public.policies
where version = (select max(version) from public.policies)
  and (   (settings #>> '{monitoring,work_schedule,windows,0,start}') is distinct from '00:00:00'
       or (settings #>> '{monitoring,work_schedule,windows,0,end}')   is distinct from '23:59:59'
       or (settings #>  '{monitoring,work_schedule,windows,0,days}')
             is distinct from '["sun","mon","tue","wed","thu","fri","sat"]'::jsonb );
