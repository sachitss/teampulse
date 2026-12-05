-- Activity evidence is admin-only (PEACE, 2026-12-06).
--
-- Previously screenshots and activity (apps, websites, input counts, idle) were
-- visible to the employee, their manager and admin. Managers and the employees
-- themselves are now removed: only an admin can view captured activity.
--
-- Every SELECT policy on screenshots, idle_events, app_events, web_events and
-- input_metrics routes through app.can_see_activity(), as does the
-- app.screenshot_key_for_view() image path, so redefining this one function
-- locks all of them to admin at once. Agent ingestion (inserts) is unaffected:
-- it is governed by the device-token policies, not this function.
create or replace function app.can_see_activity(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select app.is_admin()
$$;
