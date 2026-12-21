import Link from 'next/link';
import { requireMe, db, isHr } from '@/lib/me';
import { npr } from '@/lib/format';
import { MONTHS_EN } from '@teampulse/bs-calendar';
import { ActionForm, Submit } from '@/components/action-form';
import { requestLoanAction } from './actions';

export const metadata = { title: 'Loans' };

const DONE: Record<string, string> = {
  requested: 'Loan request submitted.', cancelled: 'Loan cancelled.',
  approved: 'Loan approved.', rejected: 'Loan rejected.', disbursed: 'Disbursement recorded.',
};

interface LoanRow {
  id: string; user_id: string; full_name: string; name_en: string; status: string;
  principal_paisa: string; instalments: number; first_bs_year: number; first_bs_month: number;
  outstanding_paisa: string | null;
}

export default async function Loans({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireMe();
  const hr = isHr(me);
  const done = DONE[(await searchParams).done ?? ''];

  const { loans, types, policy } = await db(me, async (d) => ({
    // RLS: an employee sees only their own loans; HR/admin see everyone's.
    loans: await d.query<LoanRow>(`
      select l.id, l.user_id, p.full_name, t.name_en, l.status, l.principal_paisa, l.instalments,
             l.first_bs_year, l.first_bs_month, b.outstanding_paisa
        from employee_loans l
        join profiles p on p.id = l.user_id
        join loan_types t on t.id = l.loan_type_id
        left join loan_balances b on b.loan_id = l.id
       order by (l.status = 'requested') desc, l.created_at desc`),
    types: await d.query<{ id: string; name_en: string; max_instalments: number; max_months_of_basic: string | null }>(
      `select id, name_en, max_instalments, max_months_of_basic from loan_types where active order by name_en`),
    policy: await d.one<{ max_active_loans: number; min_service_months: number; max_deduction_bp_of_gross: number }>(
      `select max_active_loans, min_service_months, max_deduction_bp_of_gross from loan_policy`),
  }));

  const pending = loans.filter((l) => l.status === 'requested');
  const active = loans.filter((l) => ['approved', 'active'].includes(l.status));
  const closed = loans.filter((l) => ['closed', 'written_off', 'rejected', 'cancelled'].includes(l.status));

  const badge = (s: string) =>
    s === 'active' ? 'ok' : s === 'requested' || s === 'approved' ? 'warn' : '';

  const row = (l: LoanRow) => (
    <div key={l.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '10px 0' }}>
      <div>
        {hr && <><strong>{l.full_name}</strong> · </>}{l.name_en}
        <span className={`badge ${badge(l.status)}`} style={{ marginLeft: 6 }}>{l.status}</span>
        <div className="small muted">
          {npr(l.principal_paisa)} · {l.instalments} instalments from {MONTHS_EN[l.first_bs_month - 1]} {l.first_bs_year}
          {l.outstanding_paisa != null && ['active', 'written_off'].includes(l.status) &&
            <> · outstanding <span className="num">{npr(l.outstanding_paisa)}</span></>}
        </div>
      </div>
      <Link href={`/loans/${l.id}`} className="btn small secondary">Open</Link>
    </div>
  );

  return (
    <>
      <div className="spread">
        <h1>Loans</h1>
        {hr && <Link href="/loans/setup" className="btn small secondary">Loan policy &amp; types</Link>}
      </div>
      {done && <p className="notice ok" role="status">{done}</p>}
      <p className="muted">
        {hr ? 'Employee loans and salary advances, repaid through payroll. You record the disbursement after the bank transfer; an admin approves.'
            : 'Borrow against your salary and repay it automatically through payroll.'}
      </p>

      {hr && pending.length > 0 && (
        <div className="card">
          <h2>Awaiting a decision <span className="badge warn">{pending.length}</span></h2>
          {pending.map(row)}
        </div>
      )}

      <div className="card">
        <h2>{hr ? 'Approved & active' : 'Your loans'} {active.length > 0 && <span className="badge">{active.length}</span>}</h2>
        {active.length === 0 ? <p className="muted">None.</p> : active.map(row)}
        {!hr && pending.map(row)}
      </div>

      {closed.length > 0 && (
        <div className="card">
          <h2 className="muted">Closed &amp; past</h2>
          {closed.map(row)}
        </div>
      )}

      <div className="card">
        <h2>Request a loan</h2>
        <p className="small muted">
          Policy: at most {policy?.max_active_loans} active loan(s) per person, after {policy?.min_service_months} months of service;
          monthly deductions capped at {(policy?.max_deduction_bp_of_gross ?? 0) / 100}% of gross.
        </p>
        <ActionForm action={requestLoanAction} resetOnOk>
          <label>Loan type
            <select name="loan_type_id" required>
              {types.map((t) => <option key={t.id} value={t.id}>{t.name_en} (up to {t.max_instalments} instalments)</option>)}
            </select>
          </label>
          <label>Amount (NPR)
            <input name="principal" inputMode="decimal" placeholder="e.g. 50000" required />
          </label>
          <label>Number of monthly instalments
            <input name="instalments" type="number" min={1} max={120} defaultValue={12} required />
          </label>
          <label>Purpose
            <input name="purpose" maxLength={500} placeholder="What the loan is for" required />
          </label>
          <Submit testId="request-loan">Submit request</Submit>
        </ActionForm>
      </div>
    </>
  );
}
