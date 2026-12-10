-- =============================================================================
-- One-time cleanup (2026-12-10): close work sessions left open from a PRIOR day.
--
-- A deploy on 8 Dec restarted the app mid-session and left agent sessions with
-- ended_at = null. The one-open-session unique index then made every subsequent
-- agent "start" fail (see the fix in web/app/agent/v1/sessions/route.ts), so the
-- agents stopped recording. Close those stale sessions now, clamped to their own
-- day's recording-window end, so no hours are inflated. Sessions opened *today*
-- are left alone (someone may genuinely be working); the route fix handles those.
--
-- On a fresh DB (CI) there are no work sessions, so this is a no-op.
-- =============================================================================

update public.work_sessions
   set ended_at = least(now(), app.work_window_end(app.kathmandu_date(started_at)))
 where ended_at is null
   and app.kathmandu_date(started_at) < app.kathmandu_date(now());

-- Close any break left open under a session the statement above just closed.
update public.breaks b
   set ended_at = coalesce(w.ended_at, now())
  from public.work_sessions w
 where b.session_id = w.id
   and b.ended_at is null
   and w.ended_at is not null;
