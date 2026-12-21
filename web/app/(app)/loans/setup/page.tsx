import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { npr } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { saveLoanPolicyAction, saveLoanTypeAction, toggleLoanTypeAction } from './actions';

export const metadata = { title: 'Loan setup' };

export default async function LoanSetup() {
  const me = await requireMe();
  if (!isHr(me)) redirect('/loans');
  const admin = isAdmin(me);

  const { policy, types } = await db(me, async (d) => ({
    policy: await d.one<{ max_deduction_bp_of_gross: number; max_active_loans: number; min_service_months: number;
      allow_during_probation: boolean; recover_on_exit: boolean; status: string }>(
      `select max_deduction_bp_of_gross, max_active_loans, min_service_months, allow_during_probation, recover_on_exit, status from loan_policy`),
    types: await d.query<{ id: string; code: string; name_en: string; max_instalments: number; interest_method: string;
      default_interest_bp: number; max_principal_paisa: string | null; max_months_of_basic: string | null; active: boolean }>(
      `select id, code, name_en, max_instalments, interest_method, default_interest_bp, max_principal_paisa, max_months_of_basic, active
         from loan_types order by active desc, name_en`),
  }));

  return (
    <>
      <p className="small"><Link href="/loans">← Loans</Link></p>
      <h1>Loan policy &amp; types</h1>
      <p className="muted">PEACE’s own loan rules. The policy decides who may borrow and how much of their pay can be deducted.</p>

      <div className="card">
        <h2>Policy {policy?.status === 'confirmed' ? <span className="badge ok">confirmed</span> : <span className="badge warn">to confirm</span>}</h2>
        {!admin && <p className="small muted">Only an admin can change the policy.</p>}
        <ActionForm action={saveLoanPolicyAction}>
          <div className="grid three">
            <div className="field"><label htmlFor="cap">Max monthly deduction (% of gross)</label>
              <input id="cap" name="max_deduction_pct" inputMode="decimal" defaultValue={(policy?.max_deduction_bp_of_gross ?? 5000) / 100} disabled={!admin} /></div>
            <div className="field"><label htmlFor="active">Max active loans / person</label>
              <input id="active" name="max_active_loans" type="number" min={1} max={10} defaultValue={policy?.max_active_loans ?? 1} disabled={!admin} /></div>
            <div className="field"><label htmlFor="svc">Min service (months)</label>
              <input id="svc" name="min_service_months" type="number" min={0} max={120} defaultValue={policy?.min_service_months ?? 6} disabled={!admin} /></div>
          </div>
          <div className="field"><label><input type="checkbox" name="allow_during_probation" value="1" defaultChecked={policy?.allow_during_probation} style={{ width: 'auto', marginRight: 8 }} disabled={!admin} />Allow loans during probation</label></div>
          <div className="field"><label><input type="checkbox" name="recover_on_exit" value="1" defaultChecked={policy?.recover_on_exit} style={{ width: 'auto', marginRight: 8 }} disabled={!admin} />Recover outstanding loans from final settlement at exit</label></div>
          <div className="field"><label><input type="checkbox" name="confirm" value="1" defaultChecked={policy?.status === 'confirmed'} style={{ width: 'auto', marginRight: 8 }} disabled={!admin} />Mark this policy confirmed by the accountant</label></div>
          {admin && <Submit testId="save-loan-policy">Save policy</Submit>}
        </ActionForm>
      </div>

      <div className="card">
        <h2>Loan types</h2>
        <table className="table">
          <thead><tr><th>Type</th><th>Interest</th><th className="num">Max instalments</th><th className="num">Cap</th><th></th></tr></thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.id} style={{ opacity: t.active ? 1 : 0.5 }}>
                <td>{t.name_en} <span className="small muted">{t.code}</span></td>
                <td>{t.interest_method === 'none' ? 'None' : `${t.default_interest_bp / 100}% ${t.interest_method}`}</td>
                <td className="num">{t.max_instalments}</td>
                <td className="num small">{t.max_principal_paisa ? npr(t.max_principal_paisa) : ''}{t.max_months_of_basic ? `${t.max_principal_paisa ? ' / ' : ''}${t.max_months_of_basic} mo basic` : ''}</td>
                <td><ActionForm action={toggleLoanTypeAction}><input type="hidden" name="id" value={t.id} /><Submit className="btn small secondary">{t.active ? 'Disable' : 'Enable'}</Submit></ActionForm></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Add a loan type</h2>
        <ActionForm action={saveLoanTypeAction} resetOnOk>
          <div className="grid two">
            <div className="field"><label htmlFor="code">Code</label><input id="code" name="code" placeholder="e.g. emergency_loan" required /></div>
            <div className="field"><label htmlFor="name_en">Name</label><input id="name_en" name="name_en" placeholder="Emergency loan" required /></div>
          </div>
          <div className="grid three">
            <div className="field"><label htmlFor="mi">Max instalments</label><input id="mi" name="max_instalments" type="number" min={1} max={120} defaultValue={12} required /></div>
            <div className="field"><label htmlFor="im">Interest method</label>
              <select id="im" name="interest_method" defaultValue="none"><option value="none">None</option><option value="flat">Flat</option><option value="reducing">Reducing balance</option></select></div>
            <div className="field"><label htmlFor="ip">Annual interest (%)</label><input id="ip" name="default_interest_pct" inputMode="decimal" defaultValue="0" /></div>
          </div>
          <div className="grid two">
            <div className="field"><label htmlFor="mp">Cap — fixed amount (NPR, optional)</label><input id="mp" name="max_principal" inputMode="decimal" placeholder="e.g. 200000" /></div>
            <div className="field"><label htmlFor="mmb">Cap — months of basic (optional)</label><input id="mmb" name="max_months_of_basic" inputMode="decimal" placeholder="e.g. 3" /></div>
          </div>
          <Submit testId="add-loan-type">Add loan type</Submit>
        </ActionForm>
      </div>
    </>
  );
}
