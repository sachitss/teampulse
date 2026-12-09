// Windows agent ↔ backend plumbing (Phase 3). Implements the auth, policy and
// storage pieces the /agent/v1 route handlers share. The contract
// (docs/prompts/agent-api-contract.md) is the source of truth for shapes and rules.
//
// Auth model mirrors the app's own sign-in: opaque random tokens, only their
// sha256 stored. device_token is long-lived (devices.device_token_hash);
// access_token is short-lived (agent_access_tokens). The server derives tenant/
// device/employee from the token — a body-supplied user/device id is never trusted.
import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { sha256, randomToken } from './crypto.ts';
import { asSystem, type Db } from './db.ts';

export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000; // ~15 min (contract §3.2)

export function hashToken(raw: string): string {
  return sha256(raw).toString('base64');
}

// ---- JSON error envelope (contract §2) ------------------------------------
type ErrCode =
  | 'invalid_payload' | 'token_expired' | 'device_revoked' | 'device_token_invalid' | 'policy_forbids'
  | 'duplicate' | 'payload_too_large' | 'rate_limited' | 'server_error' | 'unauthorized';

export function agentError(status: number, code: ErrCode, message: string, retryable: boolean, headers?: Record<string, string>) {
  return NextResponse.json({ error: { code, message, retryable } }, { status, headers });
}

export async function readJson<T = any>(req: NextRequest, maxBytes = 2_000_000): Promise<T | null> {
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > maxBytes) return null;
  try { return JSON.parse(buf.toString('utf8')) as T; } catch { return null; }
}

export function idempotencyKey(req: NextRequest): string | null {
  const k = req.headers.get('idempotency-key');
  return k && /^[0-9a-fA-F-]{36}$/.test(k) ? k : null;
}

// ---- Device authentication -------------------------------------------------
export interface AuthedDevice { deviceId: string; userId: string; }

/**
 * Resolve the Bearer access token to a live, non-revoked device.
 * Returns the device, or a ready-made error Response the handler should return.
 */
export async function authDevice(req: NextRequest): Promise<AuthedDevice | NextResponse> {
  const h = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/.exec(h);
  if (!m) return agentError(401, 'unauthorized', 'Missing bearer token.', false);
  const row = await asSystem((db) =>
    db.one<{ device_id: string; user_id: string; expires_at: string; revoked_at: string | null }>(
      `select t.device_id, d.user_id, t.expires_at, d.revoked_at
         from agent_access_tokens t join devices d on d.id = t.device_id
        where t.token_hash = $1`, [hashToken(m[1])]));
  if (!row) return agentError(401, 'token_expired', 'Unknown or stale access token.', true);
  if (row.revoked_at) return agentError(401, 'device_revoked', 'This device has been revoked.', false);
  if (new Date(row.expires_at).getTime() < Date.now()) return agentError(401, 'token_expired', 'Access token expired.', true);
  return { deviceId: row.device_id, userId: row.user_id };
}

export function isError(x: AuthedDevice | NextResponse): x is NextResponse {
  return x instanceof NextResponse;
}

// ---- Token issuing ---------------------------------------------------------
export async function issueAccessToken(db: Db, deviceId: string): Promise<{ access_token: string; access_token_expires_at: string }> {
  await db.query(`select app.agent_prune_access_tokens()`);
  const raw = randomToken(32);
  const expires = new Date(Date.now() + ACCESS_TOKEN_TTL_MS).toISOString();
  await db.query(`insert into agent_access_tokens (token_hash, device_id, expires_at) values ($1, $2, $3)`,
    [hashToken(raw), deviceId, expires]);
  return { access_token: raw, access_token_expires_at: expires };
}

/** Mint a fresh long-lived device token and store only its hash. Returns the raw token once. */
export async function newDeviceToken(db: Db, deviceId: string): Promise<string> {
  const raw = randomToken(48);
  await db.query(`update devices set device_token_hash = $2 where id = $1`, [deviceId, hashToken(raw)]);
  return raw;
}

// ---- Policy ----------------------------------------------------------------
export async function latestPolicy(db: Db): Promise<{ policy_version: number; settings: any } | null> {
  const p = await db.one<{ version: number; settings: any }>(
    `select version, settings from policies order by version desc limit 1`);
  return p ? { policy_version: p.version, settings: p.settings } : null;
}

// ---- Screenshot local storage (self-hosted; replaces cloud object storage) --
// Stored under FILES_DIR/screenshots/<userId>/<screenshotId>.jpg on the NAS
// (the app's ./files bind mount). The binary never passes through a JSON API.
function filesDir(): string {
  return process.env.FILES_DIR || '/data/files';
}
export function shotStorageKey(userId: string, id: string): string {
  return path.posix.join('screenshots', userId, `${id}.jpg`);
}
export function shotAbsPath(storageKey: string): string {
  return path.join(filesDir(), storageKey);
}
export async function writeShot(storageKey: string, bytes: Buffer): Promise<void> {
  const abs = shotAbsPath(storageKey);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, bytes);
}

// A short-lived HMAC upload token lets the agent PUT the JPEG to our own
// endpoint without a second round of auth, and without a client-supplied path.
function uploadKey(): Buffer {
  const k = process.env.ENCRYPTION_KEY;
  if (!k) throw new Error('ENCRYPTION_KEY is not set');
  return sha256('agent-upload:' + k);
}
export function signUpload(screenshotId: string, expiresMs: number): string {
  const mac = createHmac('sha256', uploadKey()).update(`${screenshotId}.${expiresMs}`).digest('base64url');
  return `${expiresMs}.${mac}`;
}
export function verifyUpload(screenshotId: string, token: string): boolean {
  const dot = token.indexOf('.');
  if (dot < 0) return false;
  const expiresMs = Number(token.slice(0, dot));
  if (!Number.isFinite(expiresMs) || expiresMs < Date.now()) return false;
  const expected = signUpload(screenshotId, expiresMs);
  const a = Buffer.from(token), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
