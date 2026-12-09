// POST /agent/v1/token/refresh  (no Authorization) — contract §3.2
// Exchange the long-lived device_token for a fresh short-lived access_token.
// Returns 401 device_revoked once an admin has revoked the device (contract §3.3).
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, readJson, hashToken, issueAccessToken } from '@/lib/agent';

export async function POST(req: NextRequest) {
  const body = await readJson<{ device_token?: string }>(req);
  const token = body?.device_token?.trim();
  if (!token) return agentError(400, 'invalid_payload', 'device_token is required.', false);

  try {
    const out = await asSystem(async (db) => {
      const d = await db.one<{ id: string; revoked_at: string | null }>(
        `select id, revoked_at from devices where device_token_hash = $1`, [hashToken(token)]);
      // Unknown token: this credential will never work again (device re-enrolled or record
      // gone), so tell the agent to re-enroll instead of letting it retry forever.
      if (!d) return { status: 401 as const, code: 'device_token_invalid' as const, msg: 'This device must be re-enrolled.' };
      if (d.revoked_at) return { status: 401 as const, code: 'device_revoked' as const, msg: 'This device has been revoked.' };
      const access = await issueAccessToken(db, d.id);
      // We do not rotate the device_token here, so the agent keeps the one it has.
      return { ok: { ...access, device_token: token } };
    });
    if ('ok' in out) return NextResponse.json(out.ok, { status: 200 });
    return agentError(out.status, out.code, out.msg, false);   // revoked / invalid token are both permanent
  } catch (e) {
    console.error('token refresh failed', e);
    return agentError(500, 'server_error', 'Token refresh failed.', true);
  }
}
