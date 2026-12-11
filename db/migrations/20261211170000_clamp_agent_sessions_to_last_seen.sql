-- =============================================================================
-- Credit agent sessions only up to the agent's last heartbeat (PEACE, 2026-12-11).
--
-- app.session_minutes credited any session with no 'stop' all the way to the 19:00
-- recording-window end. That is right for a web "forgot to stop" timer, but wrong for
-- the monitoring agent: when the agent crashed mid-day (the read-only-queue bug on
-- 8-9 Dec 2026) it never sent 'stop', so each employee's day was credited to 19:00 as
-- if they had worked the whole window — producing the inflated totals staff reported
-- (e.g. "why is my total 10h 53?") and the deduction requests that followed. Worse,
-- app.autostop_stale_timers then wrote ended_at = 19:00 onto those crashed sessions,
-- baking the wrong end time into the row.
--
-- Fix: for source='agent' sessions, bound the effective end at the device's last
-- heartbeat (devices.last_seen_at) — the last moment the agent was provably alive —
-- whether the session is still open OR was force-closed at the window end. A healthy
-- agent heartbeats continuously, so last_seen_at >= a clean stop and this never trims
-- correctly-recorded time; it only pulls back time after an agent went dark. Web
-- sessions keep the existing window-end behaviour. This is computed at read time, so
-- every historical day (8-9 Dec included) recomputes correctly on the next page load —
-- no data backfill needed. Signature unchanged.
-- =============================================================================

create or replace function app.session_minutes(p_user uuid, lo timestamptz, hi timestamptz) returns int
language sql stable security definer set search_path = public as $$
  with ws as (
    select w.id,
           greatest(w.started_at, lo) as a,
           least(
             case
               -- Agent session: never credit past the last heartbeat. Covers an open
               -- (never-stopped) session AND one autostop force-closed at 19:00.
               when w.source = 'agent'
                 then least(coalesce(w.ended_at, now()),
                            greatest(w.started_at, coalesce(d.last_seen_at, w.ended_at, now())))
               else coalesce(w.ended_at, now())
             end,
             app.work_window_end(app.kathmandu_date(w.started_at)),
             hi
           ) as b
      from public.work_sessions w
      left join public.devices d on d.id = w.device_id
     where w.user_id = p_user
       and w.started_at < hi
       and least(
             case
               when w.source = 'agent'
                 then least(coalesce(w.ended_at, now()),
                            greatest(w.started_at, coalesce(d.last_seen_at, w.ended_at, now())))
               else coalesce(w.ended_at, now())
             end,
             app.work_window_end(app.kathmandu_date(w.started_at))
           ) > lo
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
