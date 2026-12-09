import { requireMe, db, isManagerOrAbove, isHr } from '@/lib/me';
import { fmtAdShort } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { requestLeaveAction, cancelLeaveAction, decideLeaveAction } from './actions';

export const metadata = { title: 'Leave' };

const DONE: Record<string, string> = {
  approved: 'Leave approved.', rejected: 'Leave rejected.',
  documents_requested: 'Documents requested.', cancelled: 'Request cancelled.',
};
const STATUS_CLASS: Record<string, string> = {
  pending: 'warn', documents_requested: 'warn', approved: 'ok', rejected: 'bad', cancelled: '',
};
const HALF_LABEL: Record<string, string> = { first_half: ' · first half', second_half: ' · second half', none: '' };

function statusLabel(s: string): string {
  return s === 'documents_requested' ? 'documents requested' : s;
}

export default async function Leave({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireMe();
  const done = DONE[(await searchParams).done ?? ''];
  const approver = isManagerOrAbove(me);

  const { types, mine, balances, pending } = await db(me, async (d) => ({
    types: await d.query<{ id: string; name_en: string; is_statutory_right: boolean }>(
      `select id, name_en, is_statutory_right from leave_types where active order by sort_order`),
    mine: await d.query<{ id: string; start_ad: string; end_ad: string; half_day: string; days: string; status: string; reason: string | null; decision_comment: string | null; name_en: string }>(
      `select r.id, r.start_ad::text, r.end_ad::text, r.half_day, r.days, r.status, r.reason, r.decision_comment, t.name_en
         from leave_requests r join leave_types t on t.id = r.leave_type_id
        where r.user_id = auth.uid() order by r.start_ad desc limit 50`),
    // Entitlement comes from the current rule; taken = approved leave this fiscal year;
    // balance = entitlement − taken. Computed directly so it works without ledger postings.
    balances: await d.query<{ name_en: string; entitlement: string; taken: string; balance: string }>(
      `with ent as (
         select t.id, t.name_en, t.sort_order,
                coalesce((select annual_days from leave_rules lr where lr.leave_type_id = t.id
                            order by effective_from_ad desc limit 1), 0) as annual_days
           from leave_types t where t.active and t.tracks_balance
       ),
       taken as (
         select leave_type_id, sum(days) as d
           from leave_requests
          where user_id = auth.uid() and status = 'approved'
            and app.fiscal_year_of(start_ad) = app.fiscal_year_of(current_date)
          group by leave_type_id
       )
       select ent.name_en, ent.annual_days::text as entitlement,
              coalesce(tk.d, 0)::text as taken,
              (ent.annual_days - coalesce(tk.d, 0))::text as balance
         from ent left join taken tk on tk.leave_type_id = ent.id
        order by ent.sort_order`),
    // RLS limits this to the caller's direct reports (everyone for HR/admin).
    pending: approver
      ? await d.query<{ id: string; full_name: string; start_ad: string; end_ad: string; half_day: string; days: string; reason: string | null; status: string; name_en: string; is_statutory_right: boolean }>(
          `select r.id, p.full_name, r.start_ad::text, r.end_ad::text, r.half_day, r.days, r.reason, r.status, t.name_en, t.is_statutory_right
             from leave_requests r join profiles p on p.id = r.user_id join leave_types t on t.id = r.leave_type_id
            where r.status in ('pending', 'documents_requested') and r.user_id <> auth.uid()
            order by r.start_ad`)
      : [],
  }));

  return (
    <>
      <h1>Leave</h1>
      {done && <p className="notice ok" role="status">{done}</p>}

      {approver && (
        <div className="card">
          <h2>Awaiting your decision <span className="badge">{pending.length}</span></h2>
          {pending.length === 0 ? <p className="muted">Nothing waiting.</p> : pending.map((r) => (
            <div key={r.id} style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
              <div>
                <strong>{r.full_name}</strong> · {r.name_en} · {fmtAdShort(r.start_ad)}{r.end_ad !== r.start_ad ? `–${fmtAdShort(r.end_ad)}` : ''}{HALF_LABEL[r.half_day]}
                {' '}<span className="num">{Number(r.days)} day{Number(r.days) === 1 ? '' : 's'}</span>
                {r.status === 'documents_requested' && <span className="badge warn"> documents requested</span>}
                {r.is_statutory_right && <span className="badge"> statutory right</span>}
                {r.reason && <div className="small">“{r.reason}”</div>}
              </div>
              <ActionForm action={decideLeaveAction} className="row">
                <input type="hidden" name="id" value={r.id} />
                <input name="comment" placeholder="Comment (optional)" style={{ flex: 1, minWidth: 160 }} />
                {r.is_statutory_right && <input name="hr_override_reason" placeholder="HR reason (needed to reject)" style={{ flex: 1, minWidth: 160 }} />}
                <Submit className="btn small" name="to" value="approved" testId="approve-leave">Approve</Submit>
                <Submit className="btn small secondary" name="to" value="documents_requested">Ask for documents</Submit>
                <Submit className="btn small secondary" name="to" value="rejected">Reject</Submit>
              </ActionForm>
              {r.is_statutory_right && <p className="small muted" style={{ margin: '4px 0 0' }}>Sick, mourning and maternity leave are statutory rights — a manager can ask for documents but only HR can reject, with a reason.</p>}
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h2>Request leave</h2>
        <ActionForm action={requestLeaveAction} resetOnOk>
          <div className="field"><label htmlFor="lt">Type</label>
            <select id="lt" name="leave_type_id" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {types.map((t) => <option key={t.id} value={t.id}>{t.name_en}</option>)}
            </select>
          </div>
          <div className="row">
            <div className="field" style={{ flex: 1 }}><label htmlFor="sd">From</label><input id="sd" type="date" name="start_ad" required /></div>
            <div className="field" style={{ flex: 1 }}><label htmlFor="ed">To</label><input id="ed" type="date" name="end_ad" required /></div>
          </div>
          <div className="field"><label htmlFor="hd">Half day (single date only)</label>
            <select id="hd" name="half_day" defaultValue="none">
              <option value="none">Full day(s)</option>
              <option value="first_half">First half</option>
              <option value="second_half">Second half</option>
            </select>
          </div>
          <div className="field"><label htmlFor="rs">Reason</label><textarea id="rs" name="reason" rows={2} /></div>
          <Submit testId="submit-leave">Submit request</Submit>
        </ActionForm>
        <p className="small muted" style={{ marginTop: 12 }}>Working days are counted automatically — weekly offs and public holidays don’t use up leave.</p>
      </div>

      <div className="card">
        <h2>My requests</h2>
        {mine.length === 0 ? <p className="muted">No leave requests yet.</p> : mine.map((r) => (
          <div key={r.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
            <div>
              <strong>{r.name_en}</strong> · {fmtAdShort(r.start_ad)}{r.end_ad !== r.start_ad ? `–${fmtAdShort(r.end_ad)}` : ''}{HALF_LABEL[r.half_day]}
              {' '}<span className="num">{Number(r.days)} day{Number(r.days) === 1 ? '' : 's'}</span>{' '}
              <span className={`badge ${STATUS_CLASS[r.status] ?? ''}`}>{statusLabel(r.status)}</span>
              {r.decision_comment && <div className="small">Note: {r.decision_comment}</div>}
            </div>
            {(r.status === 'pending' || r.status === 'documents_requested') && (
              <ActionForm action={cancelLeaveAction} className="row">
                <input type="hidden" name="id" value={r.id} />
                <Submit className="btn small secondary">Cancel</Submit>
              </ActionForm>
            )}
          </div>
        ))}
      </div>

      <div className="card">
        <h2>My balances <span className="muted small" style={{ fontWeight: 400 }}>· this fiscal year</span></h2>
        {balances.length === 0 ? <p className="muted">No balance-tracked leave types.</p> : (
          <table>
            <thead><tr><th>Leave type</th><th className="num">Entitled</th><th className="num">Taken</th><th className="num">Balance</th></tr></thead>
            <tbody>
              {balances.map((b) => (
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
        <p className="small muted" style={{ marginTop: 12 }}>Entitled is the annual allowance; Taken counts approved leave this fiscal year; Balance is what remains.</p>
      </div>
    </>
  );
}
