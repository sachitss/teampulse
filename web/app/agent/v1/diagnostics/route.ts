// POST /agent/v1/diagnostics — contract §8
// Honest capability status from the agent. Stored on the device row so the admin
// dashboard can show which collectors work on each machine.
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError } from '@/lib/agent';

interface Body { agent_version?: string; capabilities?: any; last_error?: string | null; queue_depth?: number; clock_offset_ms?: number; }

export async function POST(req: NextRequest) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  const body = await (async () => { try { return await req.json() as Body; } catch { return {}; } })();
  try {
    await asSystem((db) => db.query(
      `update devices set last_seen_at = now(),
                          agent_version = coalesce($2, agent_version),
                          capabilities = coalesce($3, capabilities),
                          last_error = $4,
                          queue_depth = coalesce($5, queue_depth)
        where id = $1`,
      [auth.deviceId, body.agent_version ?? null, body.capabilities ? JSON.stringify(body.capabilities) : null,
       body.last_error ?? null, body.queue_depth ?? null]));
    return NextResponse.json({ accepted: true }, { status: 202 });
  } catch (e) {
    console.error('diagnostics failed', e);
    return agentError(500, 'server_error', 'Could not record diagnostics.', true);
  }
}
