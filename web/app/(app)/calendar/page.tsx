import Link from 'next/link';
import { requireMe, db } from '@/lib/me';
import { fmtAdShort } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { addItemAction, deleteItemAction } from './actions';

export const metadata = { title: 'Calendar' };

// Bikram Sambat month names (1-indexed). The app runs on the BS calendar; AD is shown alongside.
const BS = ['', 'Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // Nepal week: Sun–Sat, Saturday is the weekly holiday

// AD-date helpers (BS day d of a month maps to ad_start + (d-1)). Parse as UTC to avoid tz drift.
const addDays = (iso: string, n: number): string => {
  const dt = new Date(iso + 'T00:00:00Z');
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
};
const dowOf = (iso: string): number => new Date(iso + 'T00:00:00Z').getUTCDay();
const bsPretty = (bs: string): string => `${Number(bs.slice(8, 10))} ${BS[Number(bs.slice(5, 7))]} ${bs.slice(0, 4)}`;
const adDayMon = (ad: string): string => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(new Date(ad + 'T00:00:00Z'));

interface Holiday { ad: string; name_en: string; scope: string; approved: boolean }
interface Leave { name_en: string; s: string; e: string }
interface Item { id: string; kind: string; title: string; ad: string; bs: string; t: string | null; note: string | null; remind: boolean }

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const me = await requireMe();
  const sp = await searchParams;

  const data = await db(me, async (d) => {
    const base = (await d.one<{ today_ad: string; today_bs: string }>(
      `select app.kathmandu_date(now())::text as today_ad, app.ad_to_bs(app.kathmandu_date(now())) as today_bs`))!;
    const by = Number(sp.by) || Number(base.today_bs.slice(0, 4));
    const bm = Number(sp.bm) || Number(base.today_bs.slice(5, 7));
    const mrow = await d.one<{ ad_start: string; days: number; status: string }>(
      `select ad_start::text as ad_start, days, status from bs_calendar_months where bs_year = $1 and bs_month = $2`, [by, bm]);
    if (!mrow) return { base, by, bm, mrow: null as null };
    const first = mrow.ad_start;
    const last = addDays(mrow.ad_start, mrow.days - 1);
    return {
      base, by, bm, mrow, first, last,
      holidays: await d.query<Holiday>(
        `select holiday_ad::text as ad, name_en, scope, app.holiday_policy_approved(fiscal_year) as approved
           from holiday_calendar where holiday_ad between $1 and $2 order by holiday_ad`, [first, last]),
      leave: await d.query<Leave>(
        `select lt.name_en, r.start_ad::text as s, r.end_ad::text as e
           from leave_requests r join leave_types lt on lt.id = r.leave_type_id
          where r.user_id = auth.uid() and r.status = 'approved' and r.start_ad <= $2 and r.end_ad >= $1`, [first, last]),
      items: await d.query<Item>(
        `select id, kind, title, at_date::text as ad, app.ad_to_bs(at_date) as bs, at_time::text as t, note, remind
           from personal_calendar_items where user_id = auth.uid() and at_date between $1 and $2
          order by at_date, at_time nulls first`, [first, last]),
      reminders: await d.query<Item>(
        `select id, kind, title, at_date::text as ad, app.ad_to_bs(at_date) as bs, at_time::text as t, note, remind
           from personal_calendar_items where user_id = auth.uid() and remind and at_date >= app.kathmandu_date(now())
          order by at_date, at_time nulls first limit 12`),
    };
  });

  const { base, by, bm } = data;
  if (!data.mrow) {
    return (
      <>
        <h1>Calendar</h1>
        <div className="card"><p className="muted">That month ({BS[bm] ?? bm} {by}) is outside the loaded BS calendar.</p>
          <Link className="btn small" href="/calendar">Back to this month</Link></div>
      </>
    );
  }
  const { mrow, first, last, holidays, leave, items, reminders } = data;
  const todayBy = Number(base.today_bs.slice(0, 4));
  const todayBm = Number(base.today_bs.slice(5, 7));
  const isCurrent = by === todayBy && bm === todayBm;
  const prev = bm === 1 ? { by: by - 1, bm: 12 } : { by, bm: bm - 1 };
  const next = bm === 12 ? { by: by + 1, bm: 1 } : { by, bm: bm + 1 };

  // Index markers by AD date (each BS day maps to one AD date).
  const holBy = new Map<string, Holiday[]>();
  for (const h of holidays) (holBy.get(h.ad) ?? holBy.set(h.ad, []).get(h.ad)!).push(h);
  const itemsBy = new Map<string, Item[]>();
  for (const it of items) (itemsBy.get(it.ad) ?? itemsBy.set(it.ad, []).get(it.ad)!).push(it);
  const leaveAd = new Set<string>();
  for (const l of leave) for (let dd = 1; dd <= mrow.days; dd++) { const ad = addDays(first, dd - 1); if (ad >= l.s && ad <= l.e) leaveAd.add(ad); }

  const firstDow = dowOf(first);
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let dd = 1; dd <= mrow.days; dd++) cells.push(dd);
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <>
      <div className="spread">
        <h1>Calendar</h1>
        <div className="row">
          <Link className="btn small secondary" href={`/calendar?by=${prev.by}&bm=${prev.bm}`}>← {BS[prev.bm]}</Link>
          <strong style={{ minWidth: 150, textAlign: 'center' }}>{BS[bm]} {by}</strong>
          <Link className="btn small secondary" href={`/calendar?by=${next.by}&bm=${next.bm}`}>{BS[next.bm]} →</Link>
          {!isCurrent && <Link className="btn small" href="/calendar">Today</Link>}
        </div>
      </div>

      <div className="card" style={{ overflowX: 'auto' }}>
        <p className="small muted" style={{ marginTop: 0 }}>
          {BS[bm]} {by} · {fmtAdShort(first)} – {fmtAdShort(last)}{mrow.status === 'provisional' ? ' · BS year provisional (dates may shift)' : ''}
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, minWidth: 640 }}>
          {DOW.map((dw, i) => (
            <div key={dw} className="small muted" style={{ textAlign: 'center', fontWeight: 600, padding: '4px 0', color: i === 6 ? 'var(--warn, #b45309)' : undefined }}>{dw}</div>
          ))}
          {cells.map((dd, i) => {
            if (dd == null) return <div key={`b${i}`} />;
            const ad = addDays(first, dd - 1);
            const isToday = ad === base.today_ad;
            const isSat = (firstDow + dd - 1) % 7 === 6;
            const hols = holBy.get(ad) ?? [];
            const its = itemsBy.get(ad) ?? [];
            const onLeave = leaveAd.has(ad);
            const dayHoliday = hols.length > 0;
            return (
              <div key={dd} style={{
                border: isToday ? '2px solid var(--accent, #2563eb)' : '1px solid var(--line)',
                borderRadius: 6, minHeight: 90, padding: 6,
                background: dayHoliday || isSat ? 'var(--warn-bg, #fff7ed)' : onLeave ? 'var(--ok-bg, #f0fdf4)' : undefined,
              }}>
                <div className="spread" style={{ alignItems: 'baseline' }}>
                  <span style={{ fontWeight: isToday ? 700 : 600 }}>{dd}</span>
                  <span className="muted" style={{ fontSize: 11 }}>{adDayMon(ad)}</span>
                </div>
                {hols.map((h, k) => (
                  <div key={k} className="small" title={h.approved ? '' : 'provisional — not yet approved'} style={{ color: 'var(--warn, #b45309)', lineHeight: 1.2, marginTop: 2 }}>
                    {h.name_en}{h.scope === 'female' ? ' ♀' : ''}{h.approved ? '' : ' •'}
                  </div>
                ))}
                {onLeave && <div className="small" style={{ color: 'var(--ok, #15803d)', marginTop: 2 }}>On leave</div>}
                {its.map((it) => (
                  <div key={it.id} className="small" style={{ marginTop: 2 }}>
                    {it.kind === 'reminder' ? '🔔' : '📌'} {it.t ? it.t.slice(0, 5) + ' ' : ''}{it.title}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          Each cell shows the <strong>Bikram Sambat</strong> day with the Gregorian date beneath. Orange = holiday or Saturday;
          green = your approved leave; <span style={{ color: 'var(--accent,#2563eb)' }}>blue outline</span> = today.
          A “•” after a holiday means it’s provisional (awaiting admin approval). ♀ = women-only.
        </p>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2>Add to your calendar</h2>
          <ActionForm action={addItemAction} className="stack">
            <div className="row">
              <select name="kind" aria-label="Type" defaultValue="appointment">
                <option value="appointment">Appointment</option>
                <option value="reminder">Reminder</option>
              </select>
              <input name="at_date" type="date" required defaultValue={base.today_ad} aria-label="Date (Gregorian)" />
              <input name="at_time" type="time" aria-label="Time (optional)" />
            </div>
            <input name="title" type="text" required maxLength={120} placeholder="Title (e.g. Client call, Submit report)" />
            <input name="note" type="text" maxLength={300} placeholder="Note (optional)" />
            <label className="small"><input type="checkbox" name="remind" value="1" /> Remind me (show in upcoming reminders)</label>
            <Submit className="btn small" testId="add-calendar-item">Add</Submit>
          </ActionForm>
          <p className="small muted" style={{ marginTop: 6 }}>Pick the date on the Gregorian picker; it’s shown in BS everywhere else.</p>
        </div>

        <div className="card">
          <h2>Upcoming reminders <span className="badge">{reminders.length}</span></h2>
          {reminders.length === 0 ? <p className="muted">No upcoming reminders.</p> : reminders.map((r) => (
            <div key={r.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '6px 0' }}>
              <div className="small">🔔 <strong>{r.title}</strong><div className="muted">{bsPretty(r.bs)} · {fmtAdShort(r.ad)}{r.t ? ' · ' + r.t.slice(0, 5) : ''}{r.note ? ' · ' + r.note : ''}</div></div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>{BS[bm]} {by} items</h2>
        {items.length === 0 ? <p className="muted">Nothing this month.</p> : items.map((it) => (
          <div key={it.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
            <div className="small">
              {it.kind === 'reminder' ? '🔔' : '📌'} <strong>{it.title}</strong>
              <div className="muted">{bsPretty(it.bs)} · {fmtAdShort(it.ad)}{it.t ? ' · ' + it.t.slice(0, 5) : ''}{it.remind ? ' · reminder on' : ''}{it.note ? ' · ' + it.note : ''}</div>
            </div>
            <ActionForm action={deleteItemAction}>
              <input type="hidden" name="id" value={it.id} />
              <Submit className="btn small secondary">Delete</Submit>
            </ActionForm>
          </div>
        ))}
      </div>
    </>
  );
}
