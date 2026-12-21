import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { npr, fmtAdShort } from '@/lib/format';
import { MONTHS_EN } from '@teampulse/bs-calendar';
import { ActionForm, Submit } from '@/components/action-form';
import { decideLoanAction, disburseLoanAction, cancelLoanAction, writeOffLoanAction, deferInstalmentAction } from '../actions';

export const metadata = { title: 'Loan' };

const DONE: Record<string, string> = {
  approved: 'Loan approved.', rejected: 'Loan rejected.', disbursed: 'Disbursement recorded — the loan is active.',
  written_off: 'Loan written off.',
};
const LEDGER_LABEL: Record<string, string> = {
  disbursement: 'Disbursed', interest: 'Interest', repayment_payroll: 'Repaid (payroll)',
  repayment_manual: 'Repaid (manual)', adjustment: 'Adjustment', write_off: 'Written off',
};

export default async function LoanDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireMe();
  const { id } = await params;
  const done = DONE[(await searchParams).done ?? ''];
  const hr = isHr(me), admin = isAdmin(me);

  const data = await db(me, async (d) => {
    const loan = await d.one<{
      id: string; user_id: string; full_name: string; name_en: string; status: string; purpose: string;
      principal_paisa: string; interest_bp: number; interest_method: string; instalments: number;
      first_bs_year: number; first_bs_month: number; total_repayable_paisa: string | null;
      disbursed_on: string | null; disbursement_ref: string | null; decision_note: string | null;
      outstanding_paisa: string | null; repaid_paisa: string | null;
    }>(`
      select l.id, l.user_id, p.full_name, t.name_en, l.status, l.purpose, l.principal_paisa, l.interest_bp,
             l.interest_method, l.instalments, l.first_bs_year, l.first_bs_month, l.total_repayable_paisa,
             l.disbursed_on::text, l.disbursement_ref, l.decision_note, b.outstanding_paisa, b.repaid_paisa
        from employee_loans l join profiles p on p.id = l.user_id join loan_types t on t.id = l.loan_type_id
        left join loan_balances b on b.loan_id = l.id
       where l.id = $1`, [id]);
    if (!loan) return null;
    const schedule = await d.query<{ id: string; seq: number; bs_year: number; bs_month: number;
      principal_paisa: string; interest_paisa: string; due_paisa: string; status: string; note: string | null }>(
      `select id, seq, bs_year, bs_month, principal_paisa, interest_paisa, due_paisa, status, note
         from loan_schedule where loan_id = $1 order by seq`, [id]);
    const ledger = await d.query<{ entry_ad: string; kind: string; amount_paisa: string; reason: string | null }>(
      `select entry_ad::text, kind, amount_paisa, reason from loan_ledger where loan_id = $1 order by entry_ad, id`, [id]);
    return { loan, schedule, ledger };
  });
  if (!data) notFound();
  const { loan, schedule, ledger } = data;

  return (
    <>
      <p className="small"><Link href="/loans">← Loans</Link></p>
      <div className="spread">
        <h1>{loan.name_en} <span className={`badge ${loan.status === 'active' ? 'ok' : 'warn'}`}>{loan.status}</span></h1>
      </div>
      {hr && <p className="muted">{loan.full_name}</p>}
      {done && <p className="notice ok" role="status">{done}</p>}

      <div className="card">
        <div className="grid three">
          <div><div className="small muted">Principal</div><strong className="num">{npr(loan.principal_paisa)}</strong></div>
          <div><div className="small muted">Instalments</div><strong>{loan.instalments} × monthly</strong></div>
          <div><div className="small muted">Interest</div><strong>{loan.interest_method === 'none' ? 'None' : `${loan.interest_bp / 100}% ${loan.interest_method}`}</strong></div>
          <div><div className="small muted">Repayable</div><strong className="num">{npr(loan.total_repayable_paisa)}</strong></div>
          {['active', 'closed', 'written_off'].includes(loan.status) && <>
            <div><div className="small muted">Repaid</div><strong className="num">{npr(loan.repaid_paisa)}</strong></div>
            <div><div className="small muted">Outstanding</div><strong className="num">{npr(loan.outstanding_paisa)}</strong></div>
          </>}
        </div>
        <p className="small" style={{ marginTop: 10 }}><span className="muted">Purpose:</span> {loan.purpose}</p>
        {loan.disbursed_on && <p className="small muted">Disbursed {fmtAdShort(loan.disbursed_on)}{loan.disbursement_ref ? ` · ref ${loan.disbursement_ref}` : ''}</p>}
        {loan.decision_note && <p className="small muted">Note: {loan.decision_note}</p>}
      </div>

      {/* Lifecycle actions */}
      {loan.status === 'requested' && admin && me.id !== loan.user_id && (
        <div className="card">
          <h2>Decision</h2>
          <ActionForm action={decideLoanAction} className="stack">
            <input type="hidden" name="id" value={loan.id} />
            <div className="field"><label htmlFor="note">Note (optional)</label><input id="note" name="note" maxLength={200} /></div>
            <div className="row">
              <Submit className="btn" name="decision" value="approved" testId="approve-loan">Approve</Submit>
              <Submit className="btn secondary" name="decision" value="rejected">Reject</Submit>
            </div>
          </ActionForm>
        </div>
      )}
      {loan.status === 'approved' && hr && (
        <div className="card">
          <h2>Record disbursement</h2>
          <p className="small muted">Enter this after the bank transfer is made. It activates the loan and starts the repayment schedule.</p>
          <ActionForm action={disburseLoanAction}>
            <input type="hidden" name="id" value={loan.id} />
            <div className="grid two">
              <div className="field"><label htmlFor="disbursed_on">Disbursed on (AD)</label><input id="disbursed_on" name="disbursed_on" type="date" required /></div>
              <div className="field"><label htmlFor="ref">Bank reference</label><input id="ref" name="ref" maxLength={120} /></div>
            </div>
            <Submit testId="disburse-loan">Record disbursement</Submit>
          </ActionForm>
        </div>
      )}
      {(loan.status === 'requested' || loan.status === 'approved') && (hr || me.id === loan.user_id) && (
        <div className="card">
          <ActionForm action={cancelLoanAction} className="row">
            <input type="hidden" name="id" value={loan.id} />
            <Submit className="btn small secondary" testId="cancel-loan">Cancel this loan</Submit>
          </ActionForm>
        </div>
      )}

      {schedule.length > 0 && (
        <div className="card">
          <h2>Repayment schedule</h2>
          <table className="table">
            <thead><tr><th>#</th><th>Month</th><th className="num">Principal</th><th className="num">Interest</th><th className="num">Due</th><th>Status</th>{hr && <th></th>}</tr></thead>
            <tbody>
              {schedule.map((s) => (
                <tr key={s.id}>
                  <td>{s.seq}</td>
                  <td>{MONTHS_EN[s.bs_month - 1]} {s.bs_year}</td>
                  <td className="num">{npr(s.principal_paisa)}</td>
                  <td className="num">{npr(s.interest_paisa)}</td>
                  <td className="num">{npr(s.due_paisa)}</td>
                  <td><span className={`badge ${s.status === 'deducted' ? 'ok' : ''}`}>{s.status}</span>{s.note ? <span className="small muted"> {s.note}</span> : null}</td>
                  {hr && <td>{s.status === 'planned' && (
                    <ActionForm action={deferInstalmentAction}>
                      <input type="hidden" name="schedule_id" value={s.id} /><input type="hidden" name="loan_id" value={loan.id} />
                      <Submit className="btn small secondary">Defer</Submit>
                    </ActionForm>)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ledger.length > 0 && (
        <div className="card">
          <h2>Ledger</h2>
          <table className="table">
            <thead><tr><th>Date</th><th>Entry</th><th className="num">Amount</th><th>Note</th></tr></thead>
            <tbody>
              {ledger.map((g, i) => (
                <tr key={i}>
                  <td>{fmtAdShort(g.entry_ad)}</td>
                  <td>{LEDGER_LABEL[g.kind] ?? g.kind}</td>
                  <td className="num">{npr(g.amount_paisa)}</td>
                  <td className="small muted">{g.reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {loan.status === 'active' && admin && (
        <div className="card">
          <h2 className="muted">Write off</h2>
          <p className="small muted">Clears the outstanding balance and stops future deductions. Use only when the debt will not be recovered.</p>
          <ActionForm action={writeOffLoanAction}>
            <input type="hidden" name="id" value={loan.id} />
            <div className="field"><label htmlFor="wnote">Reason</label><input id="wnote" name="note" required maxLength={200} /></div>
            <Submit className="btn secondary">Write off loan</Submit>
          </ActionForm>
        </div>
      )}
    </>
  );
}
