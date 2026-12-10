import { redirect } from 'next/navigation';
import { requireMe, db, isAdmin } from '@/lib/me';
import { fmtAdShort } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { loadProvisionalHolidaysAction } from './actions';
import { PROVISIONAL_HOLIDAYS } from '@/lib/holidays-provisional';

export const metadata = { title: 'Official BS calendar check' };

interface Loaded { ad: string; name_en: string; decision: string }
interface FyRow { fy: string; total: number; pending: number; policy_status: string | null; approved: boolean }

export default async function BsCalendarPage() {
  const me = await requireMe();
  if (!isAdmin(me)) redirect('/today');

  const { loaded, fys } = await db(me, async (d) => ({
    loaded: await d.query<Loaded>(`select holiday_ad::text as ad, name_en, decision from government_holidays`),
    fys: await d.query<FyRow>(
      `select g.fiscal_year as fy,
              count(*)::int as total,
              count(*) filter (where g.decision = 'pending')::int as pending,
              (select status from holiday_policies p where p.fiscal_year = g.fiscal_year) as policy_status,
              app.holiday_policy_approved(g.fiscal_year) as approved
         from government_holidays g
        where g.fiscal_year is not null
        group by g.fiscal_year
        order by g.fiscal_year`),
  }));

  const loadedKeys = new Set(loaded.map((l) => `${l.ad}|${l.name_en}`));
  const inList = PROVISIONAL_HOLIDAYS.filter((h) => loadedKeys.has(`${h.ad}|${h.name_en}`)).length;

  // Group the declared list by festival, keeping first-seen order.
  const order: string[] = [];
  const byName = new Map<string, typeof PROVISIONAL_HOLIDAYS>();
  for (const h of PROVISIONAL_HOLIDAYS) {
    if (!byName.has(h.name_en)) { byName.set(h.name_en, []); order.push(h.name_en); }
    byName.get(h.name_en)!.push(h);
  }

  return (
    <>
      <h1>Official BS calendar check</h1>
      <div className="card">
        <p>The firm’s declared festival holidays for the coming years. Nepal’s lunar festival dates are fixed each year by the official BS calendar (gazette), and they shift from year to year — so this list is <strong>provisional</strong> until confirmed. Loading it puts the festivals on everyone’s calendar, but they do <strong>not</strong> count as paid days off until you approve that fiscal year’s holiday policy below.</p>
        <p className="small muted">Loaded {inList} of {PROVISIONAL_HOLIDAYS.length} declared festivals. Loading again only adds what’s missing — it never overwrites a date you’ve already adjusted.</p>
        <ActionForm action={loadProvisionalHolidaysAction}>
          <Submit className="btn" testId="load-provisional">Load / refresh provisional holidays</Submit>
        </ActionForm>
      </div>

      <div className="card">
        <h2>Fiscal-year status</h2>
        {fys.length === 0 ? <p className="muted">No holidays loaded yet. Use the button above.</p> : (
          <table className="table">
            <thead><tr><th>Fiscal year</th><th>Holidays</th><th>Awaiting decision</th><th>Policy</th><th>Counts as days off?</th></tr></thead>
            <tbody>
              {fys.map((r) => (
                <tr key={r.fy}>
                  <td>{r.fy}</td>
                  <td>{r.total}</td>
                  <td>{r.pending > 0 ? <span style={{ color: 'var(--warn,#b45309)' }}>⚠ {r.pending}</span> : '—'}</td>
                  <td>{r.policy_status ?? <span className="muted">none (draft)</span>}</td>
                  <td>{r.approved ? <strong style={{ color: 'var(--ok,#15803d)' }}>Yes</strong> : <span className="muted">No — provisional</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small muted" style={{ marginTop: 8 }}>Approve a fiscal year’s policy on the Holidays/Leave policy screen once you’ve confirmed its dates against the gazette. Until then the festivals stay visible but unpaid.</p>
      </div>

      <div className="card">
        <h2>Declared festivals</h2>
        <p className="small muted">♀ = women-only · <em>derived</em> = date inferred from the main festival day, confirm first.</p>
        <table className="table">
          <thead><tr><th>Festival</th><th>Dates</th></tr></thead>
          <tbody>
            {order.map((name) => (
              <tr key={name}>
                <td>{name}{byName.get(name)![0].scope === 'female' ? ' ♀' : ''}</td>
                <td className="small">
                  {byName.get(name)!.map((h, i) => {
                    const on = loadedKeys.has(`${h.ad}|${h.name_en}`);
                    return (
                      <span key={h.ad} style={{ marginRight: 12, whiteSpace: 'nowrap' }}>
                        {on ? '✓ ' : ''}{fmtAdShort(h.ad)}{h.derived ? ' (derived)' : ''}
                        {i < byName.get(name)!.length - 1 ? '' : ''}
                      </span>
                    );
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
