-- =============================================================================
-- Hours adjustments: add or deduct misreported time for a day, with approval
-- (PEACE, 2026-12-09).
--
-- A reviewer or the employee can submit a signed adjustment for a specific day
-- (e.g. "-90 min, timer was left running" or "+45 min, worked offline") with a
-- reason. It waits for a manager / HR / admin decision (you cannot approve your
-- own). Approved adjustments add to that day's recorded total on the timesheet.
-- =============================================================================

create table public.time_adjustments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  ad_date      date not null,
  minutes      int  not null check (minutes <> 0 and abs(minutes) <= 24 * 60),  -- signed: + adds, - deducts
  reason       text not null check (length(trim(reason)) > 0),
  status       public.approval_status not null default 'pending',
  requested_by uuid not null references public.profiles (id),
  decided_by   uuid references public.profiles (id),
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index on public.time_adjustments (user_id, ad_date);

alter table public.time_adjustments enable row level security;

-- Anyone who can see the person's work can see their adjustments.
create policy adjustments_read on public.time_adjustments for select to authenticated
  using (app.can_see_work(user_id));
-- The employee may submit for themselves; a manager / HR / admin for people they oversee.
create policy adjustments_insert on public.time_adjustments for insert to authenticated
  with check (requested_by = auth.uid() and status = 'pending'
              and (user_id = auth.uid() or app.is_manager_of(user_id) or app.is_hr()));
-- Only a manager / HR / admin decides (the guard trigger forbids self-approval).
create policy adjustments_decide on public.time_adjustments for update to authenticated
  using (app.is_manager_of(user_id) or app.is_hr())
  with check (app.is_manager_of(user_id) or app.is_hr());
-- The requester may withdraw their own still-pending request.
create policy adjustments_cancel on public.time_adjustments for delete to authenticated
  using (requested_by = auth.uid() and status = 'pending');

-- Block adjustments on a locked (payroll) month; stamp the decider; forbid self-approval
-- and re-deciding a settled request.
create or replace function app.guard_adjustment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if app.in_locked_period(new.user_id, app.kathmandu_day_start(new.ad_date)) then
      raise exception 'That month is locked for payroll' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if auth.uid() is null then return new; end if;                 -- service role
  if old.status <> 'pending' then
    raise exception 'This adjustment was already decided' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.user_id = auth.uid() then
      raise exception 'You cannot approve your own hours adjustment' using errcode = '42501';
    end if;
    new.decided_by := auth.uid(); new.decided_at := now();
  end if;
  return new;
end $$;
create trigger time_adjustments_guard before insert or update on public.time_adjustments
  for each row execute function app.guard_adjustment();

create trigger time_adjustments_audit after insert or update or delete on public.time_adjustments
  for each row execute function app.audit_row();
