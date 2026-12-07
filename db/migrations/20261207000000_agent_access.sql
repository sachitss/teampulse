-- Agent short-lived access tokens (Phase 3 — Windows agent).
--
-- The long-lived device_token lives hashed in devices.device_token_hash (contract §3).
-- Access tokens (contract §3.2, ~15 min) are opaque random strings, stored here as a
-- sha256 hash alongside the device they belong to — the same shape as the app's own
-- auth.sessions. The agent sends the raw token as `Authorization: Bearer <token>`; the
-- server hashes it and looks it up here. The raw token is never stored.
--
-- Written and read only by the server (role teampulse_app, which has BYPASSRLS).
-- RLS is enabled with no policy so a signed-in `authenticated` user can never read it.

create table public.agent_access_tokens (
  token_hash   text primary key,                 -- sha256(access_token), base64
  device_id    uuid not null references public.devices (id) on delete cascade,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now()
);
create index on public.agent_access_tokens (device_id);
create index on public.agent_access_tokens (expires_at);

alter table public.agent_access_tokens enable row level security;
-- Deny every signed-in person outright; only teampulse_app (BYPASSRLS) ever reads or writes it.
create policy agent_access_tokens_none on public.agent_access_tokens for all to authenticated using (false) with check (false);

-- Opportunistic cleanup of expired tokens whenever a new one is minted.
create or replace function app.agent_prune_access_tokens() returns void
language sql security definer set search_path = public as $$
  delete from public.agent_access_tokens where expires_at < now() - interval '1 day';
$$;
grant execute on function app.agent_prune_access_tokens() to teampulse_app, service_role;
