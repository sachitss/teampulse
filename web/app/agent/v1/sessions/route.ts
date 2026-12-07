// POST /agent/v1/sessions — contract §5.1
// Session + break lifecycle from the agent, mapped onto work_sessions / breaks.
// Idempotent: the agent-generated session_id is the work_session id, and the
// Idempotency-Key is the break id, so replays after a crash write nothing new.
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, authDevice, isError, idempotencyKey } from '@/lib/agent';

type SType = 'start' | 'break_start' | 'break_end' | 'resume' | 'stop' | 'privacy_pause_start' | 'privacy_pause_end';
interface Body { session_id?: string; type?: SType; task_id?: string | null; recorded_at?: string; reason?: string | null; }

const UUID = /^[0-9a-fA-F-]{36}$/;

export async function POST(req: NextRequest) {
  const auth = await authDevice(req);
  if (isError(auth)) return auth;
  const body = await (async () => { try { return await req.json() as Body; } catch { return null; } })();
  const type = body?.type;
  const sid = body?.session_id;
  const at = body?.recorded_at ? new Date(body.recorded_at) : null;
  if (!type || !sid || !UUID.test(sid) || !at || isNaN(at.getTime())) {
    return agentError(400, 'invalid_payload', 'session_id, type and recorded_at are required.', false);
  }
  const atIso = at.toISOString();
  const key = idempotencyKey(req);

  try {
    await asSystem(async (db) => {
      switch (type) {
        case 'start': {
          // is_holiday_work: a session on the person's weekly holiday, a public holiday, or an approved leave day.
          const hw = await db.one<{ h: boolean }>(
            `select (app.is_holiday_for($1, app.kathmandu_date($2::timestamptz))
                     or exists (select 1 from leave_requests r
                                where r.user_id = $1 and r.status = 'approved'
                                  and app.kathmandu_date($2::timestamptz) between r.start_ad and r.end_ad)) as h`,
            [auth.userId, atIso]);
          await db.query(
            `insert into work_sessions (id, user_id, device_id, source, started_at, is_holiday_work)
             values ($1, $2, $3, 'agent', $4, $5)
             on conflict (id) do nothing`,
            [sid, auth.userId, auth.deviceId, atIso, hw?.h ?? false]);
          break;
        }
        case 'stop':
          await db.query(`update work_sessions set ended_at = $2 where id = $1 and user_id = $3 and ended_at is null`,
            [sid, atIso, auth.userId]);
          break;
        case 'break_start':
        case 'privacy_pause_start': {
          const kind = type === 'privacy_pause_start' ? 'privacy_pause' : 'break';
          await db.query(
            `insert into breaks (id, session_id, kind, started_at)
             select coalesce($1::uuid, gen_random_uuid()), $2, $3::break_kind, $4
             where exists (select 1 from work_sessions where id = $2 and user_id = $5)
             on conflict (id) do nothing`,
            [key, sid, kind, atIso, auth.userId]);
          break;
        }
        case 'break_end':
        case 'resume':
        case 'privacy_pause_end': {
          const kind = type === 'privacy_pause_end' ? 'privacy_pause' : 'break';
          await db.query(
            `update breaks set ended_at = $2
               where id = (select b.id from breaks b join work_sessions w on w.id = b.session_id
                           where b.session_id = $1 and b.kind = $3::break_kind and b.ended_at is null
                             and w.user_id = $4 order by b.started_at desc limit 1)`,
            [sid, atIso, kind, auth.userId]);
          break;
        }
      }
    });
    return NextResponse.json({ accepted: true }, { status: 202 });
  } catch (e) {
    console.error('sessions failed', e);
    return agentError(500, 'server_error', 'Could not record session event.', true);
  }
}
