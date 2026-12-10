// WebAuthn / passkey ceremonies — biometric sign-in (fingerprint, Face ID, Windows Hello).
// Framework-independent like signin-core: every function takes the app's own Db (which may
// read schema auth). The biometric is verified on the device by the platform authenticator;
// we only ever store a public key + signature counter.
import 'server-only';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type {
  RegistrationResponseJSON, AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/server';
import type { Db } from './db.ts';
import { SignInError } from './signin-core.ts';

function rp(): { rpID: string; rpName: string; origin: string } {
  const base = process.env.APP_BASE_URL ?? 'https://teampulse.medtec24.eu';
  return { rpID: new URL(base).hostname, rpName: 'TeamPulse', origin: base };
}

const CHALLENGE_TTL = "interval '5 minutes'";

async function putChallenge(db: Db, challenge: string, kind: 'register' | 'authenticate', userId: string | null): Promise<string> {
  const row = await db.one<{ id: string }>(
    `insert into auth.webauthn_challenges (challenge, kind, user_id, expires_at)
     values ($1, $2, $3, now() + ${CHALLENGE_TTL}) returning id`, [challenge, kind, userId]);
  return row!.id;
}

/** Fetch + consume (single-use) a challenge; returns its stored challenge string and user_id. */
async function takeChallenge(db: Db, id: string, kind: 'register' | 'authenticate'): Promise<{ challenge: string; user_id: string | null }> {
  const row = await db.one<{ challenge: string; user_id: string | null }>(
    `delete from auth.webauthn_challenges
      where id = $1 and kind = $2 and expires_at > now() returning challenge, user_id`, [id, kind]);
  if (!row) throw new SignInError('That request expired. Please try again.');
  return row;
}

// ---- Registration (signed in; adds a passkey to the current account) ----------
export async function beginRegistration(db: Db, userId: string, email: string): Promise<{ options: PublicKeyCredentialCreationOptionsJSON; challengeId: string }> {
  const { rpID, rpName } = rp();
  const existing = await db.query<{ id: string; transports: string[] | null }>(
    `select id, transports from auth.webauthn_credentials where user_id = $1`, [userId]);
  const options = await generateRegistrationOptions({
    rpName, rpID,
    userName: email,
    userID: new TextEncoder().encode(userId),
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: (c.transports ?? undefined) as never })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
  });
  const challengeId = await putChallenge(db, options.challenge, 'register', userId);
  return { options, challengeId };
}

export async function finishRegistration(db: Db, userId: string, challengeId: string, response: RegistrationResponseJSON, label: string | null): Promise<void> {
  const { rpID, origin } = rp();
  const { challenge, user_id } = await takeChallenge(db, challengeId, 'register');
  if (user_id !== userId) throw new SignInError('That request was for a different account.');
  const verification = await verifyRegistrationResponse({
    response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
  });
  if (!verification.verified || !verification.registrationInfo) throw new SignInError('Could not set up this device. Please try again.');
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  await db.query(
    `insert into auth.webauthn_credentials (id, user_id, public_key, counter, transports, device_type, backed_up, label)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (id) do nothing`,
    [credential.id, userId, Buffer.from(credential.publicKey), credential.counter,
     credential.transports ?? null, credentialDeviceType, credentialBackedUp, label?.slice(0, 80) || null]);
}

// ---- Authentication (not signed in; discoverable passkey → which user) --------
export async function beginAuthentication(db: Db): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }> {
  const { rpID } = rp();
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' }); // empty allowCredentials → discoverable
  const challengeId = await putChallenge(db, options.challenge, 'authenticate', null);
  return { options, challengeId };
}

/** Verify an assertion; returns the user_id that owns the passkey, or throws. */
export async function finishAuthentication(db: Db, challengeId: string, response: AuthenticationResponseJSON): Promise<string> {
  const { rpID, origin } = rp();
  const { challenge } = await takeChallenge(db, challengeId, 'authenticate');
  const cred = await db.one<{ user_id: string; public_key: Buffer; counter: string; transports: string[] | null; active: boolean }>(
    `select c.user_id, c.public_key, c.counter, c.transports, coalesce(p.active, false) as active
       from auth.webauthn_credentials c left join public.profiles p on p.id = c.user_id
      where c.id = $1`, [response.id]);
  if (!cred) throw new SignInError('This device isn’t set up for biometric sign-in here. Sign in with your password, then add it.');
  if (!cred.active) throw new SignInError('This account is not active. Please contact PEACE’s admin.');
  const verification = await verifyAuthenticationResponse({
    response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: { id: response.id, publicKey: new Uint8Array(cred.public_key), counter: Number(cred.counter), transports: (cred.transports ?? undefined) as never },
  });
  if (!verification.verified) throw new SignInError('Biometric check did not pass. Please try again.');
  await db.query(`update auth.webauthn_credentials set counter = $2, last_used_at = now() where id = $1`,
    [response.id, verification.authenticationInfo.newCounter]);
  return cred.user_id;
}

export async function listPasskeys(db: Db, userId: string): Promise<{ id: string; label: string | null; created_at: string; last_used_at: string | null }[]> {
  return db.query(`select id, label, created_at::text, last_used_at::text from auth.webauthn_credentials
                    where user_id = $1 order by created_at desc`, [userId]);
}

export async function deletePasskey(db: Db, userId: string, id: string): Promise<void> {
  await db.query(`delete from auth.webauthn_credentials where user_id = $1 and id = $2`, [userId, id]);
}
