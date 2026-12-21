import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe, db, isHr } from '@/lib/me';
import { npr } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import {
  savePayrollRulesAction, saveTaxSlabAction, deleteTaxSlabAction, confirmTaxSlabsAction, saveAllowanceTypeAction,
} from './actions';

export const metadata = { title: 'Payroll setup' };

export default async function PayrollSetup({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireMe();
  if (!isHr(me)) redirect('/payroll');
  const qsFy = (await searchParams).fy;

  const data = await db(me, async (d) => {
    const fyNow = await d.one<{ fy: string }>(`select app.fiscal_year_of(app.kathmandu_date(now())) as fy`);
    const fy = qsFy && /^\d{4}\/\d{2}$/.test(qsFy) ? qsFy : fyNow!.fy;
    const years = await d.query<{ fiscal_year: string }>(
      `select distinct fiscal_year from payroll_rules union select $1 order by 1 desc`, [fyNow!.fy]);
    const ruleKeys = await d.query<{ rule_key: string; description: string }>(`select rule_key, description from payroll_rule_keys order by rule_key`);
    const rules = await d.query<{ rule_key: string; value_numeric: string | null; value_text: string | null; unit: string; status: string }>(
      `select rule_key, value_numeric, value_text, unit, status from payroll_rules where fiscal_year = $1`, [fy]);
    const slabs = await d.query<{ band: number; lower_paisa: string; upper_paisa: string | null; rate_bp: number; is_sst_band: boolean; status: string }>(
      `select band, lower_paisa, upper_paisa, rate_bp, is_sst_band, status from tax_slabs where fiscal_year = $1 order by band`, [fy]);
    const complete = await d.one<{ ok: boolean }>(`select app.tax_slabs_complete($1) as ok`, [fy]);
    const allowances = await d.query<{ id: string; code: string; name_en: string; part_of_basic: boolean; taxable: boolean; fixed_monthly: boolean; active: boolean }>(
      `select id, code, name_en, part_of_basic, taxable, fixed_monthly, active from allowance_types order by active desc, name_en`);
    return { fy, years, ruleKeys, rules, slabs, complete: complete?.ok ?? false, allowances };
  });
  const { fy, years, ruleKeys, rules, slabs, complete, allowances } = data;
  const ruleVal = (k: string) => {
    const r = rules.find((x) => x.rule_key === k);
    return r ? (r.value_text ?? r.value_numeric ?? '') : '';
  };
  const nextBand = (slabs.at(-1)?.band ?? 0) + 1;

  return (
    <>
      <p className="small"><Link href="/payroll">← Payroll</Link></p>
      <h1>Payroll setup — FY {fy}</h1>
      <p className="muted">The accountant maintains these. A payroll run cannot start for a year until its rules and tax slabs are complete.</p>
      <p className="small">Fiscal year: {years.map((y) => (
        y.fiscal_year === fy
          ? <strong key={y.fiscal_year} style={{ marginRight: 10 }}>{y.fiscal_year}</strong>
          : <Link key={y.fiscal_year} href={`/payroll/setup?fy=${y.fiscal_year}`} style={{ marginRight: 10 }}>{y.fiscal_year}</Link>
      ))}</p>

      {/* Rules */}
      <div className="card">
        <h2>Rules</h2>
        <ActionForm action={savePayrollRulesAction}>
          <input type="hidden" name="fiscal_year" value={fy} />
          <div className="grid two">
            {ruleKeys.map((k) => (
              <div className="field" key={k.rule_key}>
                <label htmlFor={`rk_${k.rule_key}`}>{k.description}</label>
                {k.rule_key === 'holiday_work_compensation' ? (
                  <select id={`rk_${k.rule_key}`} name={`rk_${k.rule_key}`} defaultValue={String(ruleVal(k.rule_key) || 'substitute_leave')}>
                    <option value="substitute_leave">Substitute leave</option><option value="overtime_pay">Overtime pay</option>
                  </select>
                ) : (
                  <input id={`rk_${k.rule_key}`} name={`rk_${k.rule_key}`} inputMode="decimal" defaultValue={String(ruleVal(k.rule_key))} />
                )}
              </div>
            ))}
          </div>
          <p className="small muted">Rates are in basis points (1100 = 11%), the SSF waiver is 1 or 0, the festival month is a BS month number (1–12).</p>
          <div className="field"><label><input type="checkbox" name="confirm" value="1" style={{ width: 'auto', marginRight: 8 }} />Mark all rules confirmed by the accountant</label></div>
          <Submit testId="save-rules">Save rules</Submit>
        </ActionForm>
      </div>

      {/* Tax slabs */}
      <div className="card">
        <div className="spread">
          <h2>Income-tax slabs {complete ? <span className="badge ok">complete</span> : <span className="badge warn">incomplete</span>}</h2>
          {complete && <ActionForm action={confirmTaxSlabsAction}><input type="hidden" name="fiscal_year" value={fy} /><Submit className="btn small">Confirm slabs</Submit></ActionForm>}
        </div>
        {slabs.length > 0 && (
          <table className="table">
            <thead><tr><th>Band</th><th className="num">From</th><th className="num">To</th><th className="num">Rate</th><th>SST</th><th></th></tr></thead>
            <tbody>
              {slabs.map((s) => (
                <tr key={s.band}>
                  <td>{s.band}</td><td className="num">{npr(s.lower_paisa)}</td>
                  <td className="num">{s.upper_paisa ? npr(s.upper_paisa) : 'and above'}</td>
                  <td className="num">{s.rate_bp / 100}%</td><td>{s.is_sst_band ? 'yes' : ''}</td>
                  <td><ActionForm action={deleteTaxSlabAction}><input type="hidden" name="fiscal_year" value={fy} /><input type="hidden" name="band" value={s.band} /><Submit className="btn small secondary">Remove</Submit></ActionForm></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <h3 className="small">Add / replace a band</h3>
        <ActionForm action={saveTaxSlabAction} resetOnOk>
          <input type="hidden" name="fiscal_year" value={fy} />
          <div className="grid three">
            <div className="field"><label htmlFor="band">Band #</label><input id="band" name="band" type="number" min={1} max={20} defaultValue={nextBand} required /></div>
            <div className="field"><label htmlFor="lower">From (NPR, annual)</label><input id="lower" name="lower" inputMode="decimal" required /></div>
            <div className="field"><label htmlFor="upper">To (NPR, annual)</label><input id="upper" name="upper" inputMode="decimal" /></div>
            <div className="field"><label htmlFor="rate_pct">Rate (%)</label><input id="rate_pct" name="rate_pct" inputMode="decimal" required /></div>
            <div className="field"><label><input type="checkbox" name="open_top" value="1" style={{ width: 'auto', marginRight: 8 }} />Top band (no upper limit)</label></div>
            <div className="field"><label><input type="checkbox" name="is_sst_band" value="1" style={{ width: 'auto', marginRight: 8 }} />1% Social Security Tax band (waived for SSF)</label></div>
          </div>
          <Submit testId="save-slab">Save band</Submit>
        </ActionForm>
      </div>

      {/* Allowance types */}
      <div className="card">
        <h2>Allowance types</h2>
        <table className="table">
          <thead><tr><th>Allowance</th><th>In SSF base</th><th>Taxable</th><th>Fixed monthly</th></tr></thead>
          <tbody>{allowances.map((a) => (
            <tr key={a.id} style={{ opacity: a.active ? 1 : 0.5 }}>
              <td>{a.name_en} <span className="small muted">{a.code}</span></td>
              <td>{a.part_of_basic ? '✓' : ''}</td><td>{a.taxable ? '✓' : ''}</td><td>{a.fixed_monthly ? '✓' : ''}</td>
            </tr>
          ))}</tbody>
        </table>
        <h3 className="small">Add an allowance type</h3>
        <ActionForm action={saveAllowanceTypeAction} resetOnOk>
          <div className="grid two">
            <div className="field"><label htmlFor="code">Code</label><input id="code" name="code" placeholder="e.g. transport" required /></div>
            <div className="field"><label htmlFor="name_en">Name</label><input id="name_en" name="name_en" placeholder="Transport allowance" required /></div>
          </div>
          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            <label style={{ fontWeight: 400 }}><input type="checkbox" name="part_of_basic" value="1" style={{ width: 'auto', marginRight: 6 }} />Counts toward the SSF base</label>
            <label style={{ fontWeight: 400 }}><input type="checkbox" name="taxable" value="1" defaultChecked style={{ width: 'auto', marginRight: 6 }} />Taxable</label>
            <label style={{ fontWeight: 400 }}><input type="checkbox" name="fixed_monthly" value="1" defaultChecked style={{ width: 'auto', marginRight: 6 }} />Fixed every month</label>
          </div>
          <Submit testId="add-allowance" >Add allowance type</Submit>
        </ActionForm>
      </div>
    </>
  );
}
