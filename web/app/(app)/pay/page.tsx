import Link from 'next/link';
import { requireMe, db, isHr } from '@/lib/me';
import { npr, fmtAdShort } from '@/lib/format';

export const metadata = { title: 'Pay packages' };

interface PkgRow {
  user_id: string; full_name: string; job_title: string | null; grade_code: string | null;
  effective_from_ad: string; ssf_enrolled: boolean;
  basic_monthly_paisa: string; allowances_monthly_paisa: string; gross_monthly_paisa: string;
  ssf_employee_monthly_paisa: string; ssf_employer_monthly_paisa: string;
  festival_allowance_annual_paisa: string; cash_pay_annual_paisa: string; cost_to_company_annual_paisa: string;
  outside_grade_range: boolean; rules_missing: boolean; rules_unconfirmed: boolean;
}

export default async function Pay() {
  const me = await requireMe();
  const hr = isHr(me);

  const rows = await db(me, (d) => d.query<PkgRow>(
    // RLS: an employee sees only their own row; HR/admin see everyone.
    `select user_id, full_name, job_title, grade_code, effective_from_ad::text, ssf_enrolled,
            basic_monthly_paisa, allowances_monthly_paisa, gross_monthly_paisa,
            ssf_employee_monthly_paisa, ssf_employer_monthly_paisa,
            festival_allowance_annual_paisa, cash_pay_annual_paisa, cost_to_company_annual_paisa,
            outside_grade_range, rules_missing, rules_unconfirmed
       from pay_package_overview order by full_name`));

  const anyRulesIssue = rows.some((r) => r.rules_missing || r.rules_unconfirmed);

  if (!hr) {
    const p = rows[0];
    return (
      <>
        <h1>My pay package</h1>
        {!p ? <p className="muted">No salary has been recorded for you yet. HR will add it.</p> : (
          <div className="card">
            <p className="small muted">Effective {fmtAdShort(p.effective_from_ad)}{p.grade_code ? ` · grade ${p.grade_code}` : ''}</p>
            <div className="grid two">
              <div><div className="small muted">Basic (monthly)</div><strong className="num">{npr(p.basic_monthly_paisa)}</strong></div>
              <div><div className="small muted">Allowances (monthly)</div><strong className="num">{npr(p.allowances_monthly_paisa)}</strong></div>
              <div><div className="small muted">Gross (monthly)</div><strong className="num">{npr(p.gross_monthly_paisa)}</strong></div>
              <div><div className="small muted">SSF — you contribute</div><strong className="num">{npr(p.ssf_employee_monthly_paisa)}</strong></div>
              <div><div className="small muted">Festival allowance (year)</div><strong className="num">{npr(p.festival_allowance_annual_paisa)}</strong></div>
              <div><div className="small muted">Annual cash pay</div><strong className="num">{npr(p.cash_pay_annual_paisa)}</strong></div>
            </div>
            <p className="small muted" style={{ marginTop: 10 }}>These figures are before income tax, which depends on your whole year and is worked out on each payslip.</p>
          </div>
        )}
      </>
    );
  }

  const totalCtc = rows.reduce((s, r) => s + Number(r.cost_to_company_annual_paisa), 0);
  const totalGross = rows.reduce((s, r) => s + Number(r.gross_monthly_paisa), 0);

  return (
    <>
      <div className="spread">
        <h1>Pay packages</h1>
        <Link href="/pay/grades" className="btn small secondary">Grades &amp; benefits</Link>
      </div>
      <p className="muted">Everyone’s current pay scheme. Monthly figures and the annual cost to company (before income tax).</p>

      {anyRulesIssue && (
        <p className="notice warn">Some SSF or festival rules for this fiscal year are missing or not yet confirmed by the accountant,
          so a few figures may be incomplete. <Link href="/payroll/setup">Review payroll rules →</Link></p>
      )}

      <div className="card">
        <div className="grid three">
          <div><div className="small muted">People</div><strong>{rows.length}</strong></div>
          <div><div className="small muted">Monthly gross (all)</div><strong className="num">{npr(totalGross)}</strong></div>
          <div><div className="small muted">Annual cost to company</div><strong className="num">{npr(totalCtc)}</strong></div>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead><tr>
              <th>Employee</th><th>Grade</th><th className="num">Basic</th><th className="num">Gross/mo</th>
              <th className="num">SSF (ee/er)</th><th className="num">Annual CTC</th><th></th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.user_id}>
                  <td>{r.full_name}{r.job_title ? <div className="small muted">{r.job_title}</div> : null}</td>
                  <td>{r.grade_code ?? '—'}{r.outside_grade_range && <span className="badge warn" style={{ marginLeft: 4 }}>out of range</span>}</td>
                  <td className="num">{npr(r.basic_monthly_paisa)}</td>
                  <td className="num">{npr(r.gross_monthly_paisa)}</td>
                  <td className="num small">{npr(r.ssf_employee_monthly_paisa)} / {npr(r.ssf_employer_monthly_paisa)}</td>
                  <td className="num">{npr(r.cost_to_company_annual_paisa)}</td>
                  <td><Link href={`/pay/${r.user_id}`} className="btn small secondary">Salary</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
