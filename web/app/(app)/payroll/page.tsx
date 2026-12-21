import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe, db, isHr } from '@/lib/me';
import { npr } from '@/lib/format';
import { MONTHS_EN } from '@teampulse/bs-calendar';
import { ActionForm, Submit } from '@/components/action-form';
import { createRunAction } from './actions';

export const metadata = { title: 'Payroll' };

const STATUS_BADGE: Record<string, string> = { draft: 'warn', review: 'warn', approved: 'ok', published: 'ok' };

export default async function Payroll() {
  const me = await requireMe();
  if (!isHr(me)) redirect('/today');

  const { runs, months, confirmed } = await db(me, async (d) => ({
    runs: await d.query<{ id: string; bs_year: number; bs_month: number; status: string; is_parallel_run: boolean;
      employees: string; net_paisa: string | null }>(`
      select r.id, r.bs_year, r.bs_month, r.status, r.is_parallel_run,
             (select count(*) from payroll_lines l where l.run_id = r.id) as employees,
             (select sum(l.net_paisa) from payroll_lines l where l.run_id = r.id) as net_paisa
        from payroll_runs r order by r.bs_year desc, r.bs_month desc`),
    // Months up to today that don't yet have a run.
    months: await d.query<{ bs_year: number; bs_month: number }>(`
      select m.bs_year, m.bs_month from bs_calendar_months m
       where m.ad_start <= app.kathmandu_date(now())
         and not exists (select 1 from payroll_runs r where r.bs_year = m.bs_year and r.bs_month = m.bs_month)
       order by m.ad_start desc limit 12`),
    confirmed: await d.one<{ ok: boolean }>(`select app.payroll_rules_confirmed_now() as ok`),
  }));

  return (
    <>
      <div className="spread">
        <h1>Payroll</h1>
        <span className="row" style={{ gap: 8 }}>
          <Link href="/payroll/budget" className="btn small secondary">Salary budget</Link>
          <Link href="/payroll/setup" className="btn small secondary">Rules &amp; tax</Link>
        </span>
      </div>
      <p className="muted">TeamPulse calculates and documents payroll — it never moves money. Each run goes draft → review → approved (admin) → published.</p>

      {!confirmed?.ok && (
        <p className="notice warn">The accountant has not yet confirmed this fiscal year’s SSF and festival rules.
          Runs still calculate, but check the figures. <Link href="/payroll/setup">Open payroll setup →</Link></p>
      )}

      <div className="card">
        <h2>Start a run</h2>
        {months.length === 0 ? <p className="muted">Every month up to now already has a run.</p> : (
          <ActionForm action={createRunAction} className="row">
            <select name="run" aria-label="Month" required style={{ maxWidth: 260 }}>
              {months.map((m) => <option key={`${m.bs_year}-${m.bs_month}`} value={`${m.bs_year}.${m.bs_month}`}>{MONTHS_EN[m.bs_month - 1]} {m.bs_year}</option>)}
            </select>
            <Submit testId="create-run">Start run</Submit>
          </ActionForm>
        )}
        <p className="small muted">A run can only start once the fiscal year’s payroll rules and tax slabs are complete.</p>
      </div>

      <div className="card">
        <h2>Runs</h2>
        {runs.length === 0 ? <p className="muted">No runs yet.</p> : (
          <table className="table">
            <thead><tr><th>Month</th><th>Status</th><th className="num">People</th><th className="num">Net total</th><th></th></tr></thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>{MONTHS_EN[r.bs_month - 1]} {r.bs_year}{r.is_parallel_run && <span className="badge grey" style={{ marginLeft: 6 }}>parallel</span>}</td>
                  <td><span className={`badge ${STATUS_BADGE[r.status] ?? ''}`}>{r.status}</span></td>
                  <td className="num">{r.employees}</td>
                  <td className="num">{npr(r.net_paisa)}</td>
                  <td><Link href={`/payroll/${r.id}`} className="btn small secondary">Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
