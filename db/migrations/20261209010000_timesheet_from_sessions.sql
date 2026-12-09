-- =============================================================================
-- Timesheet hours from work sessions, minus breaks (PEACE, 2026-12-09).
--
-- Until now the timesheet summed web-timer time_entries only, so the monitoring
-- agent's tracked time never reached the timesheet. Both the agent and the web
-- "Start work" flow write work_sessions (+ breaks), so computing automatic hours
-- from work_sessions covers both sources and lets us deduct break / privacy-pause
-- time. Manual entries (source='manual') stay separate — they are the add/deduct
-- time that needs approval.
--
-- All time is credited only inside the recording window (07:00-19:00 Nepal) and
-- only up to the window end of the session's start day, so a session left open
-- overnight never bleeds across midnight (consistent with the timer auto-stop).
-- =============================================================================

-- Recording-window START for a Kathmandu date, from the active policy (default 07:00).
create or replace function app.work_window_start(p_date date) returns timestamptz
language sql stable security definer set search_path = public as $$
  select app.kathmandu_day_start(p_date)
       + (coalesce(
            (select settings #>> '{monitoring,work_schedule,windows,0,start}'
               from public.policies order by version desc limit 1),
            '07:00')::time - time '00:00')
$$;
grant execute on function app.work_window_start(date) to authenticated;

-- Net worked minutes for a user inside [lo, hi): gross work-session time within the
-- range minus break/privacy-pause time within the range. Each session is clamped to
-- the recording-window end of its own start day (open sessions run to now()). Covers
-- agent and web sessions alike.
create or replace function app.session_minutes(p_user uuid, lo timestamptz, hi timestamptz) returns int
language sql stable security definer set search_path = public as $$
  with ws as (
    select w.id,
           greatest(w.started_at, lo) as a,
           least(coalesce(w.ended_at, now()), app.work_window_end(app.kathmandu_date(w.started_at)), hi) as b
      from public.work_sessions w
     where w.user_id = p_user
       and w.started_at < hi
       and least(coalesce(w.ended_at, now()), app.work_window_end(app.kathmandu_date(w.started_at))) > lo
  ),
  gross as (select id, a, b, greatest(0, extract(epoch from (b - a))) as sec from ws),
  brk as (
    select g.id,
           coalesce(sum(greatest(0, extract(epoch from (
             least(coalesce(bk.ended_at, now()), g.b) - greatest(bk.started_at, g.a))))), 0) as sec
      from gross g
      join public.breaks bk on bk.session_id = g.id
     group by g.id
  )
  select coalesce(round(sum(greatest(0, g.sec - coalesce(b.sec, 0))) / 60), 0)::int
    from gross g left join brk b on b.id = g.id
$$;
grant execute on function app.session_minutes(uuid, timestamptz, timestamptz) to authenticated;
