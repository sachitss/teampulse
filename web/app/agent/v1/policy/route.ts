// GET /agent/v1/policy — contract §4
// The agent ships with everything off and only turns features on from this.
// We return the newest org-wide policy row verbatim, tagged with its version.
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError, latestPolicy } from '@/lib/agent';

export async function GET(req: NextRequest) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  try {
    const p = await asSystem((db) => latestPolicy(db));
    if (!p) return agentError(500, 'server_error', 'No monitoring policy is configured.', true);
    // settings already carries { monitoring: {...}, privacy_pause: {...} } (contract §4).
    return NextResponse.json({ policy_version: p.policy_version, ...p.settings }, { status: 200 });
  } catch (e) {
    console.error('policy failed', e);
    return agentError(500, 'server_error', 'Could not load policy.', true);
  }
}
