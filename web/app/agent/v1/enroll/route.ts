// POST /agent/v1/enroll  (no Authorization) — contract §3.1
// One-time enrollment code -> a device bound to one employee, plus the first tokens.
// Idempotent on machine_fingerprint so re-running the installer on the same PC is safe.
import { type NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, readJson, hashToken, issueAccessToken, newDeviceToken } from '@/lib/agent';

interface Body {
  enrollment_code?: string;
  device?: { hostname?: string; os?: string; agent_version?: string; machine_fingerprint?: string };
}

export async function POST(req: NextRequest) {
  const body = await readJson<Body>(req);
  const code = body?.enrollment_code?.trim();
  const dev = body?.device;
  const fp = dev?.machine_fingerprint?.trim();
  if (!code || !fp || !dev?.hostname) return agentError(400, 'invalid_payload', 'enrollment_code, device.hostname and device.machine_fingerprint are required.', false);

  try {
    const result = await asSystem(async (db) => {
      const ec = await db.one<{ id: string; user_id: string; used_at: string | null; expires_at: string; device_id: string | null }>(
        `select id, user_id, used_at, expires_at, device_id from enrollment_codes where code_hash = $1`, [hashToken(code)]);
      const existing = await db.one<{ id: string; user_id: string; revoked_at: string | null }>(
        `select id, user_id, revoked_at from devices where machine_fingerprint = $1`, [fp]);

      if (!ec) return { error: 'Enrollment code not recognised.' };
      if (new Date(ec.expires_at).getTime() < Date.now()) return { error: 'Enrollment code has expired.' };

      // A used code is only acceptable when re-running the installer on the same machine
      // (the code was used by exactly this fingerprint's device).
      if (ec.used_at && !(existing && ec.device_id === existing.id)) {
        return { error: 'Enrollment code has already been used.' };
      }
      // Block only an ACTIVE enrollment to a different employee. A revoked device may be
      // re-enrolled — to the same or a different person — which re-binds and reactivates it.
      if (existing && !existing.revoked_at && existing.user_id !== ec.user_id) {
        return { error: 'This computer is already enrolled to a different employee. Revoke it first.' };
      }

      let deviceId: string;
      if (existing && existing.user_id === ec.user_id) {
        // Same employee (re-running the installer, or re-enrolling after a revoke):
        // reactivate the existing device in place. user_id is unchanged, so the
        // evidence rows that reference devices(id, user_id) stay valid.
        deviceId = existing.id;
        await db.query(`update devices set hostname = $2, os = $3, agent_version = $4, enrolled_at = now(), revoked_at = null where id = $1`,
          [deviceId, dev.hostname, dev.os ?? null, dev.agent_version ?? null]);
        // Supersede any older access tokens for this device.
        await db.query(`delete from agent_access_tokens where device_id = $1`, [deviceId]);
      } else {
        // Either a brand-new machine, or a *revoked* machine being handed to a DIFFERENT
        // employee (an active one was blocked above). We must not re-point user_id on the
        // old row — its captured evidence references devices(id, user_id). Instead retire
        // the old row (freeing the machine fingerprint, keeping its history under the
        // previous owner) and create a fresh device for the new employee.
        if (existing) {
          await db.query(
            `update devices set machine_fingerprint = machine_fingerprint || ':retired:' || extract(epoch from now())::bigint where id = $1`,
            [existing.id]);
        }
        const d = await db.one<{ id: string }>(
          `insert into devices (user_id, hostname, os, agent_version, machine_fingerprint, device_token_hash)
           values ($1, $2, $3, $4, $5, 'pending') returning id`,
          [ec.user_id, dev.hostname, dev.os ?? null, dev.agent_version ?? null, fp]);
        deviceId = d!.id;
      }

      await db.query(`update enrollment_codes set used_at = now(), device_id = $2 where id = $1`, [ec.id, deviceId]);
      const device_token = await newDeviceToken(db, deviceId);
      const access = await issueAccessToken(db, deviceId);
      return { ok: { device_id: deviceId, employee_id: ec.user_id, device_token, ...access } };
    });

    if ('error' in result) return agentError(400, 'invalid_payload', result.error ?? 'Enrollment failed.', false);
    return NextResponse.json(result.ok, { status: 200 });
  } catch (e) {
    console.error('enroll failed', e);
    return agentError(500, 'server_error', 'Enrollment failed.', true);
  }
}
