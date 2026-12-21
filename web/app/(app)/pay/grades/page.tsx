import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe, db, isHr } from '@/lib/me';
import { npr } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { saveGradeAction, saveBenefitTypeAction } from './actions';

export const metadata = { title: 'Grades & benefits' };

export default async function Grades() {
  const me = await requireMe();
  if (!isHr(me)) redirect('/pay');
  const today = new Date().toISOString().slice(0, 10);

  const { grades, benefits } = await db(me, async (d) => ({
    grades: await d.query<{ grade_id: string; code: string; name: string; basic_min_paisa: string; basic_max_paisa: string;
      headcount: string; cost_to_company_annual_paisa: string | null; outside_range_count: string }>(`
      select grade_id, code, name, basic_min_paisa, basic_max_paisa, headcount, cost_to_company_annual_paisa, outside_range_count
        from pay_grade_overview order by code`),
    benefits: await d.query<{ id: string; code: string; name_en: string; taxable: boolean; active: boolean }>(
      `select id, code, name_en, taxable, active from benefit_types order by active desc, name_en`),
  }));

  return (
    <>
      <p className="small"><Link href="/pay">← Pay packages</Link></p>
      <h1>Grades &amp; benefits</h1>
      <p className="muted">The salary scale (grades) and the non-cash benefits used in the pay-package overview.</p>

      <div className="card">
        <h2>Pay grades</h2>
        {grades.length > 0 ? (
          <table className="table">
            <thead><tr><th>Grade</th><th className="num">Basic range</th><th className="num">People</th><th className="num">Annual CTC</th><th></th></tr></thead>
            <tbody>{grades.map((g) => (
              <tr key={g.grade_id}>
                <td>{g.code} <span className="small muted">{g.name}</span></td>
                <td className="num small">{npr(g.basic_min_paisa)} – {npr(g.basic_max_paisa)}</td>
                <td className="num">{g.headcount}{Number(g.outside_range_count) > 0 && <span className="badge warn" style={{ marginLeft: 4 }}>{g.outside_range_count} out</span>}</td>
                <td className="num">{npr(g.cost_to_company_annual_paisa)}</td>
                <td></td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="muted">No grades yet.</p>}
        <h3 className="small">Add a grade</h3>
        <ActionForm action={saveGradeAction} resetOnOk>
          <div className="grid three">
            <div className="field"><label htmlFor="code">Code</label><input id="code" name="code" placeholder="e.g. L3" required /></div>
            <div className="field"><label htmlFor="name">Name</label><input id="name" name="name" placeholder="Senior" required /></div>
            <div className="field"><label htmlFor="eff">Effective from (AD)</label><input id="eff" name="effective_from_ad" type="date" defaultValue={today} required /></div>
            <div className="field"><label htmlFor="min">Basic minimum (NPR)</label><input id="min" name="basic_min" inputMode="decimal" required /></div>
            <div className="field"><label htmlFor="max">Basic maximum (NPR)</label><input id="max" name="basic_max" inputMode="decimal" required /></div>
          </div>
          <Submit testId="add-grade">Add grade</Submit>
        </ActionForm>
      </div>

      <div className="card">
        <h2>Benefit types</h2>
        {benefits.length > 0 && (
          <table className="table">
            <thead><tr><th>Benefit</th><th>Taxable</th></tr></thead>
            <tbody>{benefits.map((b) => (
              <tr key={b.id} style={{ opacity: b.active ? 1 : 0.5 }}><td>{b.name_en} <span className="small muted">{b.code}</span></td><td>{b.taxable ? '✓' : ''}</td></tr>
            ))}</tbody>
          </table>
        )}
        <h3 className="small">Add a benefit type</h3>
        <ActionForm action={saveBenefitTypeAction} resetOnOk>
          <div className="grid two">
            <div className="field"><label htmlFor="bcode">Code</label><input id="bcode" name="code" placeholder="e.g. group_insurance" required /></div>
            <div className="field"><label htmlFor="bname">Name</label><input id="bname" name="name_en" placeholder="Group insurance" required /></div>
          </div>
          <label style={{ fontWeight: 400 }}><input type="checkbox" name="taxable" value="1" style={{ width: 'auto', marginRight: 6 }} />Taxable benefit</label>
          <div style={{ marginTop: 10 }}><Submit testId="add-benefit-type">Add benefit type</Submit></div>
        </ActionForm>
      </div>
    </>
  );
}
