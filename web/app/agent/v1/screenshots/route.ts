// POST /agent/v1/screenshots — contract §7.1
// Register a screenshot and hand back a short-lived upload URL. The JPEG bytes
// never pass through this JSON API; the agent PUTs them to the upload URL next.
// Self-hosted: the "upload URL" points at our own /upload endpoint and the file
// lands under FILES_DIR on the NAS (not cloud object storage).
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError, shotStorageKey, signUpload } from '@/lib/agent';

const UUID = /^[0-9a-fA-F-]{36}$/;
const UPLOAD_TTL_MS = 10 * 60 * 1000;

interface Body {
  screenshot_id?: string; captured_at?: string; session_id?: string | null; task_id?: string | null;
  command_id?: string | null; reason?: string; image?: { format?: string; width?: number; height?: number; bytes?: number };
}

export async function POST(req: NextRequest) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  const body = await (async () => { try { return await req.json() as Body; } catch { return null; } })();
  const id = body?.screenshot_id;
  const cap = body?.captured_at ? new Date(body.captured_at) : null;
  if (!id || !UUID.test(id) || !cap || isNaN(cap.getTime())) {
    return agentError(400, 'invalid_payload', 'screenshot_id and captured_at are required.', false);
  }
  const sid = body?.session_id && UUID.test(body.session_id) ? body.session_id : null;
  const tid = body?.task_id && UUID.test(body.task_id) ? body.task_id : null;
  const storageKey = shotStorageKey(auth.userId, id);

  try {
    const forbidden = await asSystem(async (db) => {
      const allowed = await db.one<{ ok: boolean }>(`select app.monitoring_allowed($1) as ok`, [auth.userId]);
      if (!allowed?.ok) return true;
      await db.query(
        `insert into screenshots (id, user_id, device_id, session_id, task_id, captured_at, reason, status, storage_key, width, height, bytes)
         values ($1,$2,$3,(select id from work_sessions where id=$4 and user_id=$2),(select id from tasks where id=$5),$6,'scheduled','pending_upload',$7,$8,$9,$10)
         on conflict (id) do nothing`,
        [id, auth.userId, auth.deviceId, sid, tid, cap.toISOString(), storageKey,
         body?.image?.width ?? null, body?.image?.height ?? null, body?.image?.bytes ?? null]);
      return false;
    });
    if (forbidden) return agentError(403, 'policy_forbids', 'Monitoring is not permitted for this employee.', false);

    const expiresMs = Date.now() + UPLOAD_TTL_MS;
    const base = (process.env.APP_BASE_URL ?? '').replace(/\/$/, '');
    const upload_url = `${base}/agent/v1/screenshots/${id}/upload?token=${signUpload(id, expiresMs)}`;
    return NextResponse.json({ upload_url, expires_at: new Date(expiresMs).toISOString(), storage_key: storageKey }, { status: 200 });
  } catch (e) {
    console.error('screenshots register failed', e);
    return agentError(500, 'server_error', 'Could not register screenshot.', true);
  }
}
