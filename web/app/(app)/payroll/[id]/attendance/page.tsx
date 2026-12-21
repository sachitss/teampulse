import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireMe, db, isHr } from '@/lib/me';
import { MONTHS_EN } from '@teampulse/bs-calendar';
import { ActionForm, Submit } from '@/components/action-form';
import { updateAttendanceAction } from '../../actions';

export const metadata = { title: 'Attendance' };

export default async function Attendance({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMe();
  if (!isHr(me)) redirect('/today');
  const { id } = await params;

  const data = await db(me, async (d) => {
    const run = await d.one<{ bs_year: number; bs_month: number; status: string }>(
      `select bs_year, bs_month, status from payroll_runs where id = $1`, [id]);
    if (!run) return null;
    const rows = await d.query<{ user_id: string; full_name: string; working_days: string; days_worked: string;
      unpaid_leave_days: string; paid_leave_days: Record<string, number>; overtime_hours_approved: string; status: string }>(`
      select a.user_id, p.full_name, a.working_days, a.days_worked, a.unpaid_leave_days, a.paid_leave_days,
             a.overtime_hours_approved, a.status
        from attendance_summaries a join profiles p on p.id = a.user_id
       where a.bs_year = $1 and a.bs_month = $2 order by p.full_name`, [run.bs_year, run.bs_month]);
    return { run, rows };
  });
  if (!data) notFound();
  const { run, rows } = data;
  const locked = run.status === 'approved' || run.status === 'published';

  return (
    <>
      <p className="small"><Link href={`/payroll/${id}`}>← Run</Link></p>
      <h1>Attendance — {MONTHS_EN[run.bs_month - 1]} {run.bs_year}</h1>
      <p className="muted">Drafted from the calendar and approved leave. Adjust working days, unpaid leave and approved overtime, then mark each row reviewed. Recalculate the run afterwards.</p>
      {rows.length === 0 && <p className="notice warn">No attendance yet. Go back and “Draft attendance” first.</p>}

      {rows.map((r) => (
        <div className="card" key={r.user_id}>
          <div className="spread">
            <strong>{r.full_name}</strong>
            <span className={`badge ${r.status === 'reviewed' ? 'ok' : 'warn'}`}>{r.status}</span>
          </div>
          <p className="small muted">
            Days worked {Number(r.days_worked)} · paid leave {Object.entries(r.paid_leave_days ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}
          </p>
          <ActionForm action={updateAttendanceAction}>
            <input type="hidden" name="run_id" value={id} />
            <input type="hidden" name="user_id" value={r.user_id} />
            <input type="hidden" name="bs_year" value={run.bs_year} />
            <input type="hidden" name="bs_month" value={run.bs_month} />
            <div className="grid three">
              <div className="field"><label htmlFor={`w${r.user_id}`}>Working days</label><input id={`w${r.user_id}`} name="working_days" inputMode="decimal" defaultValue={Number(r.working_days)} disabled={locked} /></div>
              <div className="field"><label htmlFor={`u${r.user_id}`}>Unpaid leave days</label><input id={`u${r.user_id}`} name="unpaid_leave_days" inputMode="decimal" defaultValue={Number(r.unpaid_leave_days)} disabled={locked} /></div>
              <div className="field"><label htmlFor={`o${r.user_id}`}>Overtime hours</label><input id={`o${r.user_id}`} name="overtime_hours_approved" inputMode="decimal" defaultValue={Number(r.overtime_hours_approved)} disabled={locked} /></div>
            </div>
            {!locked && (
              <div className="row">
                <Submit className="btn small secondary">Save</Submit>
                <label style={{ fontWeight: 400 }}><input type="checkbox" name="reviewed" value="1" style={{ width: 'auto', marginRight: 6 }} />Mark reviewed</label>
              </div>
            )}
          </ActionForm>
        </div>
      ))}
    </>
  );
}
