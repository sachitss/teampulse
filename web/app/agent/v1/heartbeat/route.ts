// POST /agent/v1/heartbeat — contract §5.2
// Liveness + the agent's current status. In Lite there is no command channel
// (no manager-triggered screenshots), so commands is always empty.
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError, latestPolicy } from '@/lib/agent';

interface Body { agent_version?: string; policy_version?: number; active_session_id?: string | null; queue_depth?: number; capabilities?: any; }

export async function POST(req: NextRequest) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  const body = await (async () => { try { return await req.json() as Body; } catch { return {}; } })();
  try {
    const current = await asSystem(async (db) => {
      await db.query(
        `update devices set last_seen_at = now(),
                            agent_version = coalesce($2, agent_version),
                            policy_version_seen = $3,
                            queue_depth = $4,
                            capabilities = coalesce($5, capabilities)
          where id = $1`,
        [auth.deviceId, body.agent_version ?? null, body.policy_version ?? null,
         body.queue_depth ?? null, body.capabilities ? JSON.stringify(body.capabilities) : null]);
      return await latestPolicy(db);
    });
    return NextResponse.json({ policy_version: current?.policy_version ?? body.policy_version ?? 0, commands: [] }, { status: 200 });
  } catch (e) {
    console.error('heartbeat failed', e);
    return agentError(500, 'server_error', 'Heartbeat failed.', true);
  }
}
