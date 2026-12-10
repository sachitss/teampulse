-- =============================================================================
-- 0014 Biometric sign-in (WebAuthn / passkeys)
--
-- Lets people sign in with the device's own fingerprint / Face ID / Windows Hello.
-- The biometric never leaves the device: WebAuthn only exchanges public-key
-- credentials, and the server stores a public key + signature counter — no
-- fingerprint, no face data, nothing secret. Lives in schema `auth` like the rest
-- of sign-in; only the web server's own login (teampulse_app) touches it.
--
-- A passkey proves possession of the device AND user verification (the biometric),
-- so a passkey sign-in yields an aal2 session (same level as password + TOTP).
-- =============================================================================

create table auth.webauthn_credentials (
  id            text primary key,                                  -- credential ID (base64url)
  user_id       uuid not null references auth.users (id) on delete cascade,
  public_key    bytea not null,                                    -- COSE public key
  counter       bigint not null default 0,                        -- signature counter (clone detection)
  transports    text[],                                            -- usb, internal, hybrid, …
  device_type   text,                                             -- singleDevice | multiDevice
  backed_up     boolean not null default false,
  label         text,                                             -- e.g. "Sachit's iPhone"
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index on auth.webauthn_credentials (user_id);

-- Short-lived single-use challenges. The client gets an opaque id back and returns it on
-- finish; the server looks up the challenge string by that id, so the challenge itself never
-- rides in a cookie. For authentication user_id is null (discoverable credential).
create table auth.webauthn_challenges (
  id          uuid primary key default gen_random_uuid(),
  challenge   text not null,
  user_id     uuid references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('register', 'authenticate')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

-- Signed-in people get nothing in schema auth; only the app login role does.
revoke all on auth.webauthn_credentials, auth.webauthn_challenges from anon, authenticated, service_role;
grant all on auth.webauthn_credentials, auth.webauthn_challenges to teampulse_app;

-- Audit registering a passkey (no key material copied).
create trigger webauthn_cred_audit after insert on auth.webauthn_credentials
  for each row execute function app.audit_auth_event('passkey_registered');
