import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireMe, db, isHr } from '@/lib/me';
import { npr } from '@/lib/format';
import { MONTHS_EN } from '@teampulse/bs-calendar';
import { PrintButton } from './print-button';

export const metadata = { title: 'Payslip' };

interface WorkingStep { label: string; detail: string; amount_paisa: number }

export default async function Payslip({ params }: { params: Promise<{ id: string; userId: string }> }) {
  const me = await requireMe();
  const { id, userId } = await params;

  const data = await db(me, async (d) => {
    // RLS: HR sees any; an employee sees their own only once the run is published.
    const line = await d.one<{
      full_name: string; job_title: string | null; bs_year: number; bs_month: number; status: string;
      basic_paisa: string; allowances: Record<string, string>; overtime_paisa: string; festival_allowance_paisa: string;
      additions_paisa: string; unpaid_leave_deduction_paisa: string; gross_paisa: string; ssf_employee_paisa: string;
      ssf_employer_paisa: string; tds_paisa: string; loan_deduction_paisa: string; other_deductions_paisa: string;
      net_paisa: string; working: WorkingStep[];
    }>(`
      select p.full_name, p.job_title, r.bs_year, r.bs_month, r.status,
             l.basic_paisa, l.allowances, l.overtime_paisa, l.festival_allowance_paisa, l.additions_paisa,
             l.unpaid_leave_deduction_paisa, l.gross_paisa, l.ssf_employee_paisa, l.ssf_employer_paisa,
             l.tds_paisa, l.loan_deduction_paisa, l.other_deductions_paisa, l.net_paisa, l.working
        from payroll_lines l
        join payroll_runs r on r.id = l.run_id
        join profiles p on p.id = l.user_id
       where l.run_id = $1 and l.user_id = $2`, [id, userId]);
    const org = await d.one<{ legal_name: string | null }>(`select legal_name from org_settings limit 1`).catch(() => null);
    return { line, org };
  });
  if (!data?.line) notFound();
  const l = data.line;
  const hr = isHr(me);

  const earnings: [string, string][] = [
    ['Basic salary', l.basic_paisa],
    ...Object.entries(l.allowances ?? {}).map(([k, v]) => [`Allowance — ${k}`, v] as [string, string]),
    ...(Number(l.overtime_paisa) ? [['Overtime', l.overtime_paisa] as [string, string]] : []),
    ...(Number(l.festival_allowance_paisa) ? [['Festival allowance', l.festival_allowance_paisa] as [string, string]] : []),
    ...(Number(l.additions_paisa) ? [['Additions', l.additions_paisa] as [string, string]] : []),
  ];
  const deductions: [string, string][] = [
    ...(Number(l.unpaid_leave_deduction_paisa) ? [['Unpaid leave', l.unpaid_leave_deduction_paisa] as [string, string]] : []),
    ...(Number(l.ssf_employee_paisa) ? [['SSF (employee)', l.ssf_employee_paisa] as [string, string]] : []),
    ...(Number(l.tds_paisa) ? [['Income tax (TDS)', l.tds_paisa] as [string, string]] : []),
    ...(Number(l.loan_deduction_paisa) ? [['Loan instalment', l.loan_deduction_paisa] as [string, string]] : []),
    ...(Number(l.other_deductions_paisa) ? [['Other deductions', l.other_deductions_paisa] as [string, string]] : []),
  ];

  return (
    <>
      <div className="spread no-print">
        <p className="small"><Link href={`/payroll/${id}`}>← Run</Link></p>
        <PrintButton />
      </div>
      {!hr && l.status !== 'published' && <p className="notice warn no-print">This payslip is not final until the run is published.</p>}

      <div className="card payslip">
        <div className="spread">
          <div>
            <h1 style={{ marginBottom: 2 }}>Payslip</h1>
            <p className="muted" style={{ margin: 0 }}>{data.org?.legal_name ?? 'PEACE Consultancy'}</p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <strong>{MONTHS_EN[l.bs_month - 1]} {l.bs_year}</strong>
            <div className="small muted">{l.status}</div>
          </div>
        </div>
        <p style={{ marginTop: 8 }}><strong>{l.full_name}</strong>{l.job_title ? <span className="muted"> · {l.job_title}</span> : null}</p>

        <div className="grid two" style={{ marginTop: 12 }}>
          <div>
            <h2>Earnings</h2>
            <table className="table">
              <tbody>{earnings.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{npr(v)}</td></tr>)}</tbody>
              <tfoot><tr style={{ fontWeight: 700, borderTop: '1px solid var(--line)' }}><td>Gross</td><td className="num">{npr(l.gross_paisa)}</td></tr></tfoot>
            </table>
          </div>
          <div>
            <h2>Deductions</h2>
            <table className="table">
              <tbody>{deductions.length ? deductions.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{npr(v)}</td></tr>) : <tr><td className="muted">None</td><td></td></tr>}</tbody>
              <tfoot><tr style={{ fontWeight: 700, borderTop: '1px solid var(--line)' }}><td>Total deductions</td><td className="num">{npr(Number(l.gross_paisa) - Number(l.net_paisa))}</td></tr></tfoot>
            </table>
          </div>
        </div>

        <div className="card" style={{ background: 'var(--brand-soft)', marginTop: 12 }}>
          <div className="spread"><strong>Net pay</strong><strong className="num" style={{ fontSize: '1.3rem' }}>{npr(l.net_paisa)}</strong></div>
        </div>

        <p className="small muted" style={{ marginTop: 12 }}>Employer also contributes {npr(l.ssf_employer_paisa)} to the SSF on your behalf (not deducted from your pay).</p>

        {hr && l.working?.length > 0 && (
          <details className="no-print" style={{ marginTop: 12 }}>
            <summary className="small">Calculation trace</summary>
            <table className="table small">
              <tbody>{l.working.map((w, i) => (
                <tr key={i}><td>{w.label}</td><td className="muted">{w.detail}</td><td className="num">{npr(w.amount_paisa)}</td></tr>
              ))}</tbody>
            </table>
          </details>
        )}
      </div>
    </>
  );
}
