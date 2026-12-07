import { redirect } from 'next/navigation';
import { requireMe, db, isAdmin } from '@/lib/me';
import { fmtDateTime } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { enrollCodeAction, revokeDeviceAction } from './actions';

export const metadata = { title: 'Devices' };

interface DeviceRow {
  id: string; full_name: string; hostname: string; os: string | null; agent_version: string | null;
  last_seen_at: string | null; revoked_at: string | null; queue_depth: number | null; capabilities: any;
}

function seen(d: DeviceRow): { label: string; cls: string } {
  if (d.revoked_at) return { label: 'Revoked', cls: 'bad' };
  if (!d.last_seen_at) return { label: 'Never checked in', cls: 'warn' };
  const mins = (Date.now() - new Date(d.last_seen_at).getTime()) / 60000;
  if (mins < 10) return { label: 'Online', cls: 'ok' };
  if (mins < 60 * 24) return { label: `Last seen ${fmtDateTime(d.last_seen_at)}`, cls: 'muted' };
  return { label: `Offline since ${fmtDateTime(d.last_seen_at)}`, cls: 'warn' };
}

export default async function Devices() {
  const me = await requireMe();
  if (!isAdmin(me)) redirect('/today');

  const people = await db(me, (d) => d.query<{ id: string; full_name: string }>(
    `select id, full_name from profiles where active order by full_name`));
  const devices = await db(me, (d) => d.query<DeviceRow>(
    `select dv.id, p.full_name, dv.hostname, dv.os, dv.agent_version, dv.last_seen_at, dv.revoked_at, dv.queue_depth, dv.capabilities
       from devices dv join profiles p on p.id = dv.user_id
      order by (dv.revoked_at is not null), p.full_name, dv.enrolled_at`));

  return (
    <>
      <div className="spread"><div><h1>Devices</h1><p className="muted">Enroll the monitoring agent on each team member’s Windows computer.</p></div></div>

      <div className="card">
        <h2>Enroll a device</h2>
        <p className="small muted">Pick the person, generate a one-time code, then enter it in the agent installer on their computer. The code is valid for 24 hours and works once.</p>
        <ActionForm action={enrollCodeAction}>
          <div className="row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <label style={{ flex: 1, minWidth: 220 }}>Employee
              <select name="user_id" defaultValue="" required>
                <option value="" disabled>Choose an employee…</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </label>
            <Submit testId="gen-enroll-code">Generate code</Submit>
          </div>
        </ActionForm>
      </div>

      <div className="card table-wrap">
        <h2>Enrolled devices</h2>
        {devices.length === 0 ? <p className="muted">No devices enrolled yet.</p> : (
          <table>
            <thead><tr><th>Employee</th><th>Computer</th><th>Agent</th><th>Status</th><th>Queue</th><th></th></tr></thead>
            <tbody>
              {devices.map((d) => {
                const s = seen(d);
                return (
                  <tr key={d.id} style={d.revoked_at ? { opacity: 0.55 } : undefined}>
                    <td>{d.full_name}</td>
                    <td>{d.hostname}<br /><span className="small muted">{d.os ?? ''}</span></td>
                    <td>{d.agent_version ?? '—'}</td>
                    <td><span className={`small ${s.cls}`}>{s.label}</span></td>
                    <td>{d.queue_depth ?? 0}</td>
                    <td>{!d.revoked_at && (
                      <ActionForm action={revokeDeviceAction}>
                        <input type="hidden" name="device_id" value={d.id} />
                        <Submit className="btn small secondary" testId={`revoke-${d.id}`}>Revoke</Submit>
                      </ActionForm>
                    )}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
