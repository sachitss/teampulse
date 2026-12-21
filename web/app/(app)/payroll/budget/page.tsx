import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe, isHr } from '@/lib/me';
import { npr } from '@/lib/format';

export const metadata = { title: 'Salary budget' };

// PEACE / BIMDAS fixed grade scale. Gross is the policy figure in PAISA (the app's
// money unit — npr() divides by 100 for display); the rest follows the 60:20:10:4:6
// salary split and employer SSF of 20% of basic. HR/Admin only.
const SPLIT = { basic: 0.6, skill: 0.2, transport: 0.1, comm: 0.04, meal: 0.06 };
const SSF_ER = 0.2; // employer SSF, % of basic
const GRADES: { grade: string; gross: number; adjust?: string }[] = [
  { grade: 'Trainee', gross: 2_500_000 },
  { grade: 'After probation', gross: 2_800_000 },
  { grade: 'After 1 year', gross: 3_000_000 },
  { grade: 'Junior Supervisor', gross: 3_600_000, adjust: 'tunable' },
  { grade: 'Senior Supervisor', gross: 4_000_000, adjust: 'tunable' },
  { grade: 'Manager', gross: 5_000_000, adjust: 'negotiable' },
  { grade: 'Part-time (4 hrs)', gross: 1_500_000 },
  { grade: 'Part-time (6 hrs)', gross: 2_800_000 },
];

export default async function Budget() {
  const me = await requireMe();
  if (!isHr(me)) redirect('/payroll');

  const rows = GRADES.map((g) => {
    const basic = g.gross * SPLIT.basic;
    const empSsf = basic * SSF_ER;
    const monthly = g.gross + empSsf;
    return { ...g, basic, empSsf, monthly, annual: monthly * 12 };
  });
  const totalMonthly = rows.reduce((s, r) => s + r.monthly, 0);
  const totalAnnual = rows.reduce((s, r) => s + r.annual, 0);

  return (
    <>
      <p className="small"><Link href="/payroll">← Payroll</Link></p>
      <h1>Salary budget (grade scale)</h1>
      <p className="muted">
        The fixed PEACE / BIMDAS grade scale. Monthly company cost = gross + employer SSF (20% of basic).
        Figures <strong>exclude</strong> the festival allowance (one month’s basic / year) and non-cash benefits, which are budgeted separately.
      </p>
      <p className="small muted">Salary split: Basic 60% · Technical/Skill 20% · Transportation 10% · Communication/Internet 4% · Meal/Other 6%. For HR and Admin only.</p>

      <div className="card">
        <div className="grid two">
          <div><div className="small muted">Monthly cost — one of each grade</div><strong className="num">{npr(totalMonthly)}</strong></div>
          <div><div className="small muted">Annual cost — one of each grade</div><strong className="num">{npr(totalAnnual)}</strong></div>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="table">
            <thead><tr>
              <th>Grade</th><th className="num">Gross / mo</th><th className="num">Basic (60%)</th>
              <th className="num">Employer SSF</th><th className="num">Monthly company cost</th><th className="num">Annual company cost</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.grade}>
                  <td>{r.grade}{r.adjust && <span className="badge grey" style={{ marginLeft: 6 }}>{r.adjust}</span>}</td>
                  <td className="num">{npr(r.gross)}</td>
                  <td className="num">{npr(r.basic)}</td>
                  <td className="num">{npr(r.empSsf)}</td>
                  <td className="num">{npr(r.monthly)}</td>
                  <td className="num">{npr(r.annual)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr style={{ borderTop: '2px solid var(--line)', fontWeight: 700 }}>
              <td>Total (one of each)</td><td></td><td></td><td></td>
              <td className="num">{npr(totalMonthly)}</td><td className="num">{npr(totalAnnual)}</td>
            </tr></tfoot>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>
          Supervisor and Manager grades may be adjusted per individual. The Excel Payroll Calculator produces
          employee-wise figures (SSF, TDS, festival, net pay) and the full headcount budget.
        </p>
      </div>
    </>
  );
}
