import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { fmtDateTime, minutesHm } from '@/lib/format';
import { todayBs, MONTHS_EN } from '@teampulse/bs-calendar';
import { monthSheet } from '@/lib/timesheet';
import { ActionForm, Submit } from '@/components/action-form';
import { PersonFields } from '../person-form';
import { managersAndTeams } from '../data';
import { updatePersonAction, signInHelpAction } from '../actions';
import { signInStatus } from '@/lib/accounts';

export const metadata = { title: 'Employee' };

const PERIOD_BADGE: Record<string, string> = { open: 'grey', submitted: 'warn', approved: 'ok', locked: 'ok' };
const PERIOD_LABEL: Record<string, string> = { open: 'Open', submitted: 'Submitted', approved: 'Approved', locked: 'Locked' };

function shiftBs(y: number, m: number, by: number) {
  let mm = m + by, yy = y;
  while (mm < 1) { mm += 12; yy--; }
  while (mm > 12) { mm -= 12; yy++; }
  return { y: yy, m: mm };
}

export default async function PersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invite?: string }> }) {
  const me = await requireMe();
  if (!isHr(me)) redirect('/today');
  const { id } = await params;
  const { invite } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await db(me, async (d) => {
    const p = await d.one(`
      select p.*, p.join_date::text as join_date, p.probation_end::text as probation_end, p.exit_date::text as exit_date, e.gender
        from profiles p left join employee_profiles e on e.user_id = p.id where p.id = $1`, [id]);
    if (!p) return null;
    const consents = await d.query<{ version: number; consented_at: string; channel: string }>(
      `select version, consented_at, channel from notice_consents where user_id = $1 order by version desc`, [id]);
    // Hours overview — recorded time for the last three BS months.
    const now = todayBs();
    const hours: { label: string; recorded: number; pending: number; status: string }[] = [];
    for (let i = 0; i < 3; i++) {
      const { y, m } = shiftBs(now.year, now.month, -i);
      const s = await monthSheet(d, id, y, m);
      hours.push({ label: `${MONTHS_EN[m - 1]} ${y}`, recorded: s.totalMinutes, pending: s.pendingMinutes, status: s.period.status });
    }
    // Leave balance for this person — entitlement − approved leave taken this fiscal year.
    const leaveBalances = await d.query<{ name_en: string; entitlement: string; taken: string; balance: string }>(
      `with ent as (
         select t.id, t.name_en, t.sort_order,
                coalesce((select annual_days from leave_rules lr where lr.leave_type_id = t.id
                            order by effective_from_ad desc limit 1), 0) as annual_days
           from leave_types t where t.active and t.tracks_balance
       ),
       taken as (
         select leave_type_id, sum(days) as d from leave_requests
          where user_id = $1 and status = 'approved'
            and app.fiscal_year_of(start_ad) = app.fiscal_year_of(current_date)
          group by leave_type_id
       )
       select ent.name_en, ent.annual_days::text as entitlement, coalesce(tk.d, 0)::text as taken,
              (ent.annual_days - coalesce(tk.d, 0))::text as balance
         from ent left join taken tk on tk.leave_type_id = ent.id order by ent.sort_order`, [id]);
    return { p, consents, hours, leaveBalances, ...(await managersAndTeams(d)) };
  });
  if (!data) notFound();
  const { p, consents, hours, leaveBalances, managers, teams } = data;
  const signIn = isAdmin(me) ? await signInStatus(id) : null;
  return (
    <>
      <p className="small"><Link href="/people">← People</Link></p>
      <h1>{p.full_name}</h1>
      <p className="muted">{p.email}</p>
      {invite === 'emailed' && <p className="notice ok" role="status">Employee added. The invitation was emailed to {p.email}.</p>}
      {invite === 'pending' && <p className="notice warn" role="status">Employee added. Email is not set up, so create the invitation link under “Sign-in” below and give it to them yourself.</p>}
      <div className="card">
        <ActionForm action={updatePersonAction}>
          <input type="hidden" name="id" value={p.id} />
          <PersonFields v={p} managers={managers.filter((m) => m.id !== p.id)} teams={teams} canAdmin={isAdmin(me)} />
          <Submit testId="save-person">Save</Submit>
          {!isAdmin(me) && <p className="small muted" style={{ marginTop: 8 }}>Only an admin can change role, reporting line or active status.</p>}
        </ActionForm>
      </div>

      <div className="grid two">
        <div className="card">
          <h2>Hours overview <span className="muted small" style={{ fontWeight: 400 }}>· last 3 months</span></h2>
          <table className="table">
            <thead><tr><th>Month</th><th className="num">Recorded</th><th className="num">Pending</th><th>Status</th></tr></thead>
            <tbody>
              {hours.map((h, i) => (
                <tr key={h.label}>
                  <td>{h.label}{i === 0 && <span className="small muted"> · current</span>}</td>
                  <td className="num">{minutesHm(h.recorded)}</td>
                  <td className="num">{h.pending > 0 ? minutesHm(h.pending) : <span className="muted">—</span>}</td>
                  <td><span className={`badge ${PERIOD_BADGE[h.status] ?? ''}`}>{PERIOD_LABEL[h.status] ?? h.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small"><Link href={`/timesheet?user=${p.id}`}>Open full timesheet →</Link></p>
        </div>

        <div className="card">
          <h2>Leave balance <span className="muted small" style={{ fontWeight: 400 }}>· this fiscal year</span></h2>
          {leaveBalances.length === 0 ? <p className="muted">No balance-tracked leave types.</p> : (
            <table className="table">
              <thead><tr><th>Leave type</th><th className="num">Entitled</th><th className="num">Taken</th><th className="num">Balance</th></tr></thead>
              <tbody>
                {leaveBalances.map((b) => (
                  <tr key={b.name_en}>
                    <td>{b.name_en}</td>
                    <td className="num">{Number(b.entitlement)}</td>
                    <td className="num">{Number(b.taken)}</td>
                    <td className="num"><strong>{Number(b.balance)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="small muted" style={{ marginTop: 4 }}>Entitled = annual allowance; Taken = approved leave this fiscal year.</p>
        </div>
      </div>

      {signIn && (
        <div className="card">
          <h2>Sign-in</h2>
          <ul className="small">
            <li>Password: {signIn.hasPassword ? 'set' : signIn.pendingInvite ? 'invitation sent, not used yet' : 'not set'}{signIn.locked && <strong> — locked after too many attempts</strong>}</li>
            <li>Two-factor: {signIn.hasMfa ? 'set up' : 'not set up'}{(p.role === 'hr' || p.role === 'admin') && !signIn.hasMfa ? ' (needed for HR/admin rights)' : ''}</li>
            <li>Last sign-in: {signIn.lastSignIn ? fmtDateTime(signIn.lastSignIn) : 'never'}</li>
          </ul>
          <ActionForm action={signInHelpAction} className="row">
            <input type="hidden" name="id" value={p.id} />
            {signIn.hasPassword
              ? <Submit name="what" value="reset" className="btn small secondary" testId="reset-link">Password reset link</Submit>
              : <Submit name="what" value="invite" className="btn small secondary" testId="invite-link">{signIn.pendingInvite ? 'New invitation link' : 'Create invitation link'}</Submit>}
            {signIn.hasMfa && p.id !== me.id && <Submit name="what" value="mfa" className="btn small secondary" testId="reset-mfa">Reset two-factor</Submit>}
            {signIn.locked && <Submit name="what" value="unlock" className="btn small secondary">Unlock</Submit>}
          </ActionForm>
        </div>
      )}
      <div className="card">
        <h2>Notice consent</h2>
        {consents.length === 0 ? <p className="muted">Not consented yet. Nothing is recorded from their computer until they do.</p>
          : <ul>{consents.map((c) => <li key={c.version}>Version {c.version} — {fmtDateTime(c.consented_at)} ({c.channel})</li>)}</ul>}
      </div>
    </>
  );
}
