// POST /agent/v1/screenshots/{id}/confirm — contract §7.3
// The agent confirms the upload (or reports it was refused by policy / failed to
// capture). On success we flip the row to 'stored'; the dashboard can then show it.
import { type NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError, shotAbsPath } from '@/lib/agent';

const UUID = /^[0-9a-fA-F-]{36}$/;

interface Body { uploaded?: boolean; etag?: string; status?: 'refused_by_policy' | 'capture_failed'; detail?: string; }

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  const { id } = await params;
  if (!UUID.test(id)) return agentError(400, 'invalid_payload', 'Bad screenshot id.', false);
  const body = await (async () => { try { return await req.json() as Body; } catch { return {}; } })();

  try {
    const result = await asSystem(async (db) => {
      const row = await db.one<{ storage_key: string; status: string }>(
        `select storage_key, status from screenshots where id = $1 and user_id = $2`, [id, auth.userId]);
      if (!row) return { notfound: true };

      if (body.uploaded) {
        // Verify the file actually landed before we mark it stored.
        try { await fs.access(shotAbsPath(row.storage_key)); } catch { return { missing: true }; }
        await db.query(`update screenshots set status = 'stored', detail = null where id = $1 and status = 'pending_upload'`, [id]);
        return { status: 'stored' };
      }
      const failStatus = body.status === 'refused_by_policy' ? 'refused_by_policy' : 'capture_failed';
      await db.query(`update screenshots set status = $2, detail = $3 where id = $1 and status = 'pending_upload'`,
        [id, failStatus, body.detail ?? null]);
      return { status: failStatus };
    });

    if ('notfound' in result) return agentError(409, 'duplicate', 'No such screenshot for this device.', false);
    if ('missing' in result) return agentError(400, 'invalid_payload', 'No uploaded file found; re-upload.', true);
    return NextResponse.json({ status: result.status }, { status: 200 });
  } catch (e) {
    console.error('screenshot confirm failed', e);
    return agentError(500, 'server_error', 'Could not confirm screenshot.', true);
  }
}
