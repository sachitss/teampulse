-- =============================================================================
-- Personal calendar / organizer (PEACE, 2026-12-10).
--
-- Each person's own appointments and reminders, shown on the Calendar tab next to
-- holidays and leave. Private to the owner (and HR/admin for support). "Reminder"
-- vs "appointment" is just a kind flag; a reminder with remind=true surfaces in the
-- in-app upcoming list.
-- =============================================================================

create table public.personal_calendar_items (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null default 'appointment' check (kind in ('appointment', 'reminder')),
  title      text not null check (length(trim(title)) > 0),
  at_date    date not null,
  at_time    time,                                   -- optional time of day
  note       text,
  remind     boolean not null default false,         -- surface in the in-app upcoming list
  created_at timestamptz not null default now()
);
create index on public.personal_calendar_items (user_id, at_date);

alter table public.personal_calendar_items enable row level security;

-- Owner sees and manages their own items; HR/admin may view for support.
create policy pci_read on public.personal_calendar_items for select to authenticated
  using (user_id = auth.uid() or app.is_hr());
create policy pci_insert on public.personal_calendar_items for insert to authenticated
  with check (user_id = auth.uid());
create policy pci_update on public.personal_calendar_items for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy pci_delete on public.personal_calendar_items for delete to authenticated
  using (user_id = auth.uid());

create trigger personal_calendar_items_audit after insert or update or delete on public.personal_calendar_items
  for each row execute function app.audit_row();
