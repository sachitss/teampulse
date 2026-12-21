import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { npr } from '@/lib/format';
import { MONTHS_EN } from '@teampulse/bs-calendar';
import { ActionForm, Submit } from '@/components/action-form';
import {
  generateAttendanceAction, calculateRunAction, submitForReviewAction, reopenRunAction,
  approveRunAction, publishRunAction, addAdjustmentAction,
} from '../actions';

export const metadata = { title: 'Payroll run' };

const FLAG_LABEL: Record<string, string> = {
  no_pan: 'No PAN', no_bank_account: 'No bank account', negative_net: 'Negative net',
  variance_gt_threshold: 'Large variance',
};

export default async function Run({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMe();
  if (!isHr(me)) redirect('/today');
  const { id } = await params;
  const admin = isAdmin(me);

  const data = await db(me, async (d) => {
    const run = await d.one<{ id: string; bs_year: number; bs_month: number; fiscal_year: string; status: string;
      is_parallel_run: boolean; calendar_provisional: boolean }>(
      `select id, bs_year, bs_month, fiscal_year, status, is_parallel_run, calendar_provisional from payroll_runs where id = $1`, [id]);
    if (!run) return null;
    const lines = await d.query<{ user_id: string; full_name: string; gross_paisa: string; ssf_employee_paisa: string;
      ssf_employer_paisa: string; tds_paisa: string; loan_deduction_paisa: string; other_deductions_paisa: string;
      net_paisa: string; flags: string[] }>(`
      select l.user_id, p.full_name, l.gross_paisa, l.ssf_employee_paisa, l.ssf_employer_paisa, l.tds_paisa,
             l.loan_deduction_paisa, l.other_deductions_paisa, l.net_paisa, l.flags
        from payroll_lines l join profiles p on p.id = l.user_id where l.run_id = $1 order by p.full_name`, [id]);
    const attDraft = await d.one<{ n: string }>(
      `select count(*) n from attendance_summaries where bs_year = $1 and bs_month = $2 and status = 'draft'`,
      [run.bs_year, run.bs_month]);
    const everyone = await d.query<{ id: string; full_name: string }>(
      `select cs.user_id as id, p.full_name from current_salary cs join profiles p on p.id = cs.user_id where p.active order by p.full_name`);
    const adjustments = await d.query<{ full_name: string; kind: string; amount_paisa: string; reason: string }>(`
      select p.full_name, a.kind, a.amount_paisa, a.reason from payroll_adjustments a
        join profiles p on p.id = a.user_id where a.run_id = $1 order by p.full_name`, [id]);
    return { run, lines, attDraft, everyone, adjustments };
  });
  if (!data) notFound();
  const { run, lines, attDraft, everyone, adjustments } = data;
  const locked = run.status === 'approved' || run.status === 'published';

  const tot = lines.reduce((a, l) => ({
    gross: a.gross + Number(l.gross_paisa), ssfE: a.ssfE + Number(l.ssf_employee_paisa), ssfR: a.ssfR + Number(l.ssf_employer_paisa),
    tds: a.tds + Number(l.tds_paisa), loan: a.loan + Number(l.loan_deduction_paisa), net: a.net + Number(l.net_paisa),
  }), { gross: 0, ssfE: 0, ssfR: 0, tds: 0, loan: 0, net: 0 });

  return (
    <>
      <p className="small"><Link href="/payroll">← Payroll</Link></p>
      <div className="spread">
        <h1>{MONTHS_EN[run.bs_month - 1]} {run.bs_year}
          <span className={`badge ${run.status === 'approved' || run.status === 'published' ? 'ok' : 'warn'}`} style={{ marginLeft: 8 }}>{run.status}</span>
          {run.is_parallel_run && <span className="badge grey" style={{ marginLeft: 6 }}>parallel</span>}
        </h1>
      </div>
      <p className="muted">Fiscal year {run.fiscal_year}{run.calendar_provisional ? ' · provisional BS calendar' : ''}.</p>

      {/* Workflow */}
      <div className="card">
        <h2>Workflow</h2>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {!locked && <>
            <ActionForm action={generateAttendanceAction}><input type="hidden" name="id" value={run.id} /><Submit className="btn small secondary" testId="gen-attendance">1 · Draft attendance</Submit></ActionForm>
            <ActionForm action={calculateRunAction}><input type="hidden" name="id" value={run.id} /><Submit className="btn small" testId="calc-run">2 · Calculate</Submit></ActionForm>
          </>}
          {run.status === 'draft' && lines.length > 0 &&
            <ActionForm action={submitForReviewAction}><input type="hidden" name="id" value={run.id} /><Submit className="btn small">3 · Submit for review</Submit></ActionForm>}
          {run.status === 'review' && <>
            <ActionForm action={reopenRunAction}><input type="hidden" name="id" value={run.id} /><Submit className="btn small secondary">Reopen to draft</Submit></ActionForm>
            {admin
              ? <ActionForm action={approveRunAction}><input type="hidden" name="id" value={run.id} /><Submit className="btn small" testId="approve-run">4 · Approve (locks)</Submit></ActionForm>
              : <span className="small muted">An admin approves this run.</span>}
          </>}
          {run.status === 'approved' &&
            <ActionForm action={publishRunAction}><input type="hidden" name="id" value={run.id} /><Submit className="btn small" testId="publish-run">5 · Publish payslips</Submit></ActionForm>}
        </div>
        {attDraft && Number(attDraft.n) > 0 && !locked &&
          <p className="small muted" style={{ marginTop: 8 }}>{attDraft.n} attendance summary(ies) are still draft. <Link href={`/payroll/${run.id}/attendance`}>Review attendance →</Link></p>}
        {locked && <p className="small muted" style={{ marginTop: 8 }}>This run is locked. Corrections go into the next month as adjustments.</p>}
      </div>

      {lines.length > 0 && (
        <div className="card">
          <div className="spread">
            <h2>Register <span className="badge">{lines.length}</span></h2>
            <span className="row" style={{ gap: 8 }}>
              <Link href={`/payroll/${run.id}/export/register_csv`} className="btn small secondary">Register CSV</Link>
              <Link href={`/payroll/${run.id}/export/ssf_sheet`} className="btn small secondary">SSF</Link>
              <Link href={`/payroll/${run.id}/export/tds_summary`} className="btn small secondary">TDS</Link>
              <Link href={`/payroll/${run.id}/export/bank_csv`} className="btn small secondary">Bank CSV</Link>
            </span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr>
                <th>Employee</th><th className="num">Gross</th><th className="num">SSF (ee)</th><th className="num">TDS</th>
                <th className="num">Loan</th><th className="num">Net</th><th></th>
              </tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.user_id}>
                    <td>{l.full_name}{l.flags.length > 0 && l.flags.map((fl) => <span key={fl} className="badge warn" style={{ marginLeft: 4 }}>{FLAG_LABEL[fl] ?? fl}</span>)}</td>
                    <td className="num">{npr(l.gross_paisa)}</td>
                    <td className="num">{npr(l.ssf_employee_paisa)}</td>
                    <td className="num">{npr(l.tds_paisa)}</td>
                    <td className="num">{npr(l.loan_deduction_paisa)}</td>
                    <td className="num"><strong>{npr(l.net_paisa)}</strong></td>
                    <td><Link href={`/payroll/${run.id}/payslip/${l.user_id}`} className="btn small secondary">Payslip</Link></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr style={{ borderTop: '2px solid var(--line)', fontWeight: 700 }}>
                <td>Total</td><td className="num">{npr(tot.gross)}</td><td className="num">{npr(tot.ssfE)}</td>
                <td className="num">{npr(tot.tds)}</td><td className="num">{npr(tot.loan)}</td><td className="num">{npr(tot.net)}</td><td></td>
              </tr></tfoot>
            </table>
          </div>
          <p className="small muted">Employer SSF contribution this month: {npr(tot.ssfR)} (paid on top, not deducted from pay).</p>
        </div>
      )}

      {!locked && (
        <div className="card">
          <h2>One-off adjustment</h2>
          <p className="small muted">An addition (e.g. a bonus) or deduction (e.g. an advance) for one person this month. Recalculate to apply it.</p>
          <ActionForm action={addAdjustmentAction} resetOnOk>
            <input type="hidden" name="run_id" value={run.id} />
            <div className="grid three">
              <div className="field"><label htmlFor="emp">Employee</label><select id="emp" name="user_id" required>{everyone.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></div>
              <div className="field"><label htmlFor="kind">Type</label><select id="kind" name="kind"><option value="addition">Addition</option><option value="deduction">Deduction</option></select></div>
              <div className="field"><label htmlFor="amount">Amount (NPR)</label><input id="amount" name="amount" inputMode="decimal" required /></div>
            </div>
            <div className="field"><label htmlFor="reason">Reason</label><input id="reason" name="reason" required maxLength={200} /></div>
            <div className="field"><label><input type="checkbox" name="taxable" value="1" defaultChecked style={{ width: 'auto', marginRight: 8 }} />Taxable</label></div>
            <Submit testId="add-adjustment">Add adjustment</Submit>
          </ActionForm>
          {adjustments.length > 0 && (
            <table className="table" style={{ marginTop: 12 }}>
              <thead><tr><th>Employee</th><th>Type</th><th className="num">Amount</th><th>Reason</th></tr></thead>
              <tbody>{adjustments.map((a, i) => (
                <tr key={i}><td>{a.full_name}</td><td>{a.kind}</td><td className="num">{npr(a.amount_paisa)}</td><td className="small muted">{a.reason}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}
