// POST /agent/v1/events — contract §6
// One batched endpoint for all non-screenshot activity. Dedup by event_id.
// Consent is enforced by the database triggers; if the person has not consented
// the whole batch is refused (403 policy_forbids) so the agent stops collecting.
// Per item we use a SAVEPOINT so one bad event never sinks the batch.
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError, idempotencyKey } from '@/lib/agent';

const UUID = /^[0-9a-fA-F-]{36}$/;
const DOMAIN = /^[a-z0-9.-]+$/;

interface Ev {
  event_id?: string; kind?: string;
  recorded_at?: string; ended_at?: string; window_seconds?: number;
  session_id?: string | null; task_id?: string | null;
  app?: { name?: string; process?: string };
  web?: { domain?: string };
  metrics?: { key_events?: number; mouse_events?: number; active?: boolean };
  idle?: { duration_seconds?: number };
}

function ok(e: Ev): e is Ev & { event_id: string } { return !!e.event_id && UUID.test(e.event_id); }
function ts(s?: string): string | null { if (!s) return null; const d = new Date(s); return isNaN(d.getTime()) ? null : d.toISOString(); }

export async function POST(req: NextRequest) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  const body = await (async () => { try { return await req.json() as { batch_id?: string; events?: Ev[] }; } catch { return null; } })();
  const batchId = body?.batch_id && UUID.test(body.batch_id) ? body.batch_id : idempotencyKey(req);
  const events = Array.isArray(body?.events) ? body!.events! : null;
  if (!events) return agentError(400, 'invalid_payload', 'events array is required.', false);
  if (events.length > 500) return agentError(413, 'payload_too_large', 'Too many events in one batch.', true);

  const accepted: string[] = [];
  const rejected: { event_id: string; code: string }[] = [];

  try {
    const forbidden = await asSystem(async (db) => {
      const allowed = await db.one<{ ok: boolean }>(`select app.monitoring_allowed($1) as ok`, [auth.userId]);
      if (!allowed?.ok) return true;

      for (const e of events) {
        if (!ok(e)) { if (e.event_id) rejected.push({ event_id: e.event_id, code: 'invalid_payload' }); continue; }
        const id = e.event_id;
        const sid = e.session_id && UUID.test(e.session_id) ? e.session_id : null;
        const tid = e.task_id && UUID.test(e.task_id) ? e.task_id : null;
        const u = auth.userId, devId = auth.deviceId;
        try {
          await db.query('savepoint ev');
          if (e.kind === 'app_activity') {
            const s = ts(e.recorded_at), en = ts(e.ended_at) ?? ts(e.recorded_at);
            if (!s || !en || !e.app?.name) throw 0;
            await db.query(
              `insert into app_events (event_id, user_id, device_id, session_id, task_id, started_at, ended_at, app_name, process_name)
               values ($1,$2,$3,(select id from work_sessions where id=$4 and user_id=$2),(select id from tasks where id=$5),$6,$7,$8,$9)
               on conflict (event_id) do nothing`,
              [id, u, devId, sid, tid, s, en, e.app.name, e.app.process ?? null]);
          } else if (e.kind === 'website_activity') {
            const s = ts(e.recorded_at), en = ts(e.ended_at) ?? ts(e.recorded_at);
            const domain = (e.web?.domain ?? '').toLowerCase();
            if (!s || !en || !DOMAIN.test(domain) || domain.length > 253) throw 0;
            await db.query(
              `insert into web_events (event_id, user_id, device_id, session_id, task_id, started_at, ended_at, domain)
               values ($1,$2,$3,(select id from work_sessions where id=$4 and user_id=$2),(select id from tasks where id=$5),$6,$7,$8)
               on conflict (event_id) do nothing`,
              [id, u, devId, sid, tid, s, en, domain]);
          } else if (e.kind === 'input_metrics') {
            const s = ts(e.recorded_at), w = e.window_seconds ?? 60;
            const k = e.metrics?.key_events ?? 0, mo = e.metrics?.mouse_events ?? 0;
            if (!s || w < 10 || w > 600 || k < 0 || mo < 0 || typeof e.metrics?.active !== 'boolean') throw 0;
            await db.query(
              `insert into input_metrics (event_id, user_id, device_id, session_id, recorded_at, window_seconds, key_events, mouse_events, active)
               values ($1,$2,$3,(select id from work_sessions where id=$4 and user_id=$2),$5,$6,$7,$8,$9)
               on conflict (event_id) do nothing`,
              [id, u, devId, sid, s, w, Math.round(k), Math.round(mo), e.metrics.active]);
          } else if (e.kind === 'idle') {
            const s = ts(e.recorded_at);
            const en = ts(e.ended_at) ?? (s && e.idle?.duration_seconds != null ? new Date(new Date(s).getTime() + e.idle.duration_seconds * 1000).toISOString() : null);
            if (!s || !en) throw 0;
            await db.query(
              `insert into idle_events (event_id, user_id, device_id, session_id, started_at, ended_at)
               values ($1,$2,$3,(select id from work_sessions where id=$4 and user_id=$2),$5,$6)
               on conflict (event_id) do nothing`,
              [id, u, devId, sid, s, en]);
          } else {
            // file_activity and anything else: not collected in Lite — tell the agent to drop it.
            throw 0;
          }
          await db.query('release savepoint ev');
          accepted.push(id);
        } catch {
          await db.query('rollback to savepoint ev');
          rejected.push({ event_id: id, code: 'invalid_payload' });
        }
      }
      if (batchId) {
        await db.query(
          `insert into agent_batches (batch_id, device_id, accepted, rejected) values ($1,$2,$3,$4)
           on conflict (batch_id) do update set accepted = excluded.accepted, rejected = excluded.rejected, received_at = now()`,
          [batchId, auth.deviceId, accepted.length, rejected.length]);
      }
      return false;
    });

    if (forbidden) return agentError(403, 'policy_forbids', 'Monitoring is not permitted for this employee (no confirmed notice or consent).', false);
    return NextResponse.json({ accepted_event_ids: accepted, rejected }, { status: 202 });
  } catch (e) {
    console.error('events failed', e);
    return agentError(500, 'server_error', 'Could not store events.', true);
  }
}
