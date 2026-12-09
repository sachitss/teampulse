-- =============================================================================
-- Auto-stop guard for forgotten timers (PEACE, 2026-12-09).
--
-- A web "Start work" timer leaves an open time_entry (ended_at null) until the
-- person clicks Stop. If their computer is shut down, loses power, or the browser
-- is closed, no stop ever arrives, and every view computes coalesce(ended_at, now()),
-- so the entry keeps accruing time through the night and bleeds across midnight
-- onto the next day. (Observed: a Tuesday timer counted the whole night, showing
-- ~12h52m on Tue and ~16h39m on Wed.)
--
-- Fix: close any timer still running after its day's recording-window end
-- (19:00 Asia/Kathmandu by policy), crediting time only up to that window end.
-- This matches the office-hours contract; extra time past the window goes through a
-- manual entry with a reason and approval, as before. Idempotent and safe to run often.
-- =============================================================================

-- Recording-window end for a Kathmandu date, read from the active policy (default 19:00).
create or replace function app.work_window_end(p_date date) returns timestamptz
language sql stable security definer set search_path = public as $$
  select app.kathmandu_day_start(p_date)
       + (coalesce(
            (select settings #>> '{monitoring,work_schedule,windows,0,end}'
               from public.policies order by version desc limit 1),
            '19:00')::time - time '00:00')
$$;
grant execute on function app.work_window_end(date) to authenticated;

-- Close timers/sessions left running past their day's window end. Optional p_user
-- scopes it to one person (used on their own page load); null sweeps everyone.
-- Returns the number of time_entries closed.
create or replace function app.autostop_stale_timers(p_user uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  with upd as (
    update public.time_entries e
       set ended_at = app.work_window_end(app.kathmandu_date(e.started_at))
     where e.ended_at is null
       and (p_user is null or e.user_id = p_user)
       and app.work_window_end(app.kathmandu_date(e.started_at)) < now()
       and app.work_window_end(app.kathmandu_date(e.started_at)) > e.started_at
       and not app.in_locked_period(e.user_id, e.started_at)
     returning 1)
  select count(*) into n from upd;

  update public.work_sessions w
     set ended_at = app.work_window_end(app.kathmandu_date(w.started_at))
   where w.ended_at is null
     and (p_user is null or w.user_id = p_user)
     and app.work_window_end(app.kathmandu_date(w.started_at)) < now()
     and app.work_window_end(app.kathmandu_date(w.started_at)) > w.started_at;

  -- A session that just closed cannot have an open break hanging off it.
  update public.breaks b
     set ended_at = w.ended_at
    from public.work_sessions w
   where b.session_id = w.id and b.ended_at is null and w.ended_at is not null
     and (p_user is null or w.user_id = p_user);

  return n;
end $$;
grant execute on function app.autostop_stale_timers(uuid) to authenticated;
