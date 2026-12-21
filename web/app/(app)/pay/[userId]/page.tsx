import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { requireMe, db, isHr } from '@/lib/me';
import { npr, fmtAdShort } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { addSalaryVersionAction, saveBankDetailsAction, addBenefitAction } from './actions';

export const metadata = { title: 'Salary' };

export default async function PersonPay({ params }: { params: Promise<{ userId: string }> }) {
  const me = await requireMe();
  if (!isHr(me)) redirect('/pay');
  const { userId } = await params;

  const data = await db(me, async (d) => {
    const person = await d.one<{ full_name: string; job_title: string | null }>(
      `select full_name, job_title from profiles where id = $1`, [userId]);
    if (!person) return null;
    const salaries = await d.query<{ id: string; effective_from_ad: string; basic_paisa: string; ssf_enrolled: boolean;
      reason: string; allowances: string }>(`
      select s.id, s.effective_from_ad::text, s.basic_paisa, s.ssf_enrolled, s.reason,
             coalesce((select string_agg(t.name_en || ' ' || to_char(a.amount_paisa/100.0,'FM9,99,990'), ', ')
                        from salary_allowances a join allowance_types t on t.id = a.allowance_type_id
                       where a.salary_record_id = s.id), '') as allowances
        from salary_records s where s.user_id = $1 order by s.effective_from_ad desc`, [userId]);
    const allowanceTypes = await d.query<{ id: string; name_en: string }>(
      `select id, name_en from allowance_types where active order by name_en`);
    const grades = await d.query<{ id: string; code: string; name: string }>(
      `select id, code, name from pay_grades where active order by sort_order, code`);
    const bank = await d.one<{ pan_last4: string | null; bank_name: string | null; bank_branch: string | null; bank_account_last4: string | null }>(
      `select pan_last4, bank_name, bank_branch, bank_account_last4 from employee_bank_details where user_id = $1`, [userId]);
    const benefitTypes = await d.query<{ id: string; name_en: string }>(`select id, name_en from benefit_types where active order by name_en`);
    const benefits = await d.query<{ id: string; name_en: string; annual_value_paisa: string; start_ad: string; end_ad: string | null }>(`
      select b.id, bt.name_en, b.annual_value_paisa, b.start_ad::text, b.end_ad::text
        from employee_benefits b join benefit_types bt on bt.id = b.benefit_type_id
       where b.user_id = $1 order by b.start_ad desc`, [userId]);
    return { person, salaries, allowanceTypes, grades, bank, benefitTypes, benefits };
  });
  if (!data) notFound();
  const { person, salaries, allowanceTypes, grades, bank, benefitTypes, benefits } = data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <p className="small"><Link href="/pay">← Pay packages</Link></p>
      <h1>{person.full_name}</h1>
      {person.job_title && <p className="muted">{person.job_title}</p>}

      <div className="card">
        <h2>Salary history</h2>
        {salaries.length === 0 ? <p className="muted">No salary recorded yet.</p> : (
          <table className="table">
            <thead><tr><th>Effective (AD)</th><th className="num">Basic</th><th>Allowances</th><th>SSF</th><th>Reason</th></tr></thead>
            <tbody>
              {salaries.map((s, i) => (
                <tr key={s.id}>
                  <td>{fmtAdShort(s.effective_from_ad)}{i === 0 && <span className="badge ok" style={{ marginLeft: 6 }}>current</span>}</td>
                  <td className="num">{npr(s.basic_paisa)}</td>
                  <td className="small">{s.allowances || '—'}</td>
                  <td>{s.ssf_enrolled ? 'Enrolled' : 'No'}</td>
                  <td className="small muted">{s.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small muted">A salary version is frozen once a payroll run has used it. To change pay, add a new version with a later date.</p>
      </div>

      <div className="card">
        <h2>Add a salary version</h2>
        <ActionForm action={addSalaryVersionAction} resetOnOk>
          <input type="hidden" name="user_id" value={userId} />
          <div className="grid three">
            <div className="field"><label htmlFor="eff">Effective from (AD)</label><input id="eff" name="effective_from_ad" type="date" defaultValue={today} required /></div>
            <div className="field"><label htmlFor="basic">Basic salary (NPR/month)</label><input id="basic" name="basic" inputMode="decimal" required /></div>
            <div className="field"><label htmlFor="grade">Pay grade</label>
              <select id="grade" name="pay_grade_id" defaultValue=""><option value="">—</option>{grades.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}</select></div>
          </div>
          {allowanceTypes.length > 0 && (
            <div className="grid three">
              {allowanceTypes.map((t) => (
                <div className="field" key={t.id}><label htmlFor={`a${t.id}`}>{t.name_en} (NPR/month)</label><input id={`a${t.id}`} name={`allow_${t.id}`} inputMode="decimal" placeholder="0" /></div>
              ))}
            </div>
          )}
          <div className="field"><label><input type="checkbox" name="ssf_enrolled" value="1" defaultChecked style={{ width: 'auto', marginRight: 8 }} />Enrolled in the Social Security Fund (SSF)</label></div>
          <div className="field"><label htmlFor="reason">Reason</label><input id="reason" name="reason" placeholder="e.g. Annual increment, new hire" required maxLength={200} /></div>
          <Submit testId="save-salary">Save salary version</Submit>
        </ActionForm>
      </div>

      <div className="card">
        <h2>Bank &amp; identifiers</h2>
        <p className="small muted">PAN and account numbers are encrypted before they are stored — only the last four digits are kept in clear for display. Leave a field blank to keep the current value.</p>
        <ActionForm action={saveBankDetailsAction}>
          <input type="hidden" name="user_id" value={userId} />
          <div className="grid two">
            <div className="field"><label htmlFor="pan">PAN{bank?.pan_last4 ? ` (current …${bank.pan_last4})` : ''}</label><input id="pan" name="pan" autoComplete="off" /></div>
            <div className="field"><label htmlFor="ssf_number">SSF number</label><input id="ssf_number" name="ssf_number" autoComplete="off" /></div>
            <div className="field"><label htmlFor="bank_name">Bank name</label><input id="bank_name" name="bank_name" defaultValue={bank?.bank_name ?? ''} /></div>
            <div className="field"><label htmlFor="bank_branch">Branch</label><input id="bank_branch" name="bank_branch" defaultValue={bank?.bank_branch ?? ''} /></div>
            <div className="field"><label htmlFor="bank_account">Account number{bank?.bank_account_last4 ? ` (current …${bank.bank_account_last4})` : ''}</label><input id="bank_account" name="bank_account" autoComplete="off" /></div>
          </div>
          <Submit testId="save-bank">Save bank details</Submit>
        </ActionForm>
      </div>

      <div className="card">
        <h2>Non-cash benefits</h2>
        {benefits.length > 0 && (
          <table className="table">
            <thead><tr><th>Benefit</th><th className="num">Annual value</th><th>From</th><th>To</th></tr></thead>
            <tbody>{benefits.map((b) => (
              <tr key={b.id}><td>{b.name_en}</td><td className="num">{npr(b.annual_value_paisa)}</td><td>{fmtAdShort(b.start_ad)}</td><td>{b.end_ad ? fmtAdShort(b.end_ad) : '—'}</td></tr>
            ))}</tbody>
          </table>
        )}
        <ActionForm action={addBenefitAction} resetOnOk>
          <input type="hidden" name="user_id" value={userId} />
          <div className="grid three">
            <div className="field"><label htmlFor="bt">Benefit</label><select id="bt" name="benefit_type_id" required>{benefitTypes.map((t) => <option key={t.id} value={t.id}>{t.name_en}</option>)}</select></div>
            <div className="field"><label htmlFor="av">Annual value (NPR)</label><input id="av" name="annual_value" inputMode="decimal" required /></div>
            <div className="field"><label htmlFor="bs">From (AD)</label><input id="bs" name="start_ad" type="date" defaultValue={today} required /></div>
          </div>
          <Submit testId="add-benefit">Add benefit</Submit>
        </ActionForm>
      </div>
    </>
  );
}
