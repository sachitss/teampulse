import Link from 'next/link';
import { requireMe, db } from '@/lib/me';
import { fmtAdShort } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { addItemAction, deleteItemAction } from './actions';

export const metadata = { title: 'Calendar' };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');

interface Holiday { ad: string; name_en: string; scope: string; approved: boolean }
interface Leave { name_en: string; s: string; e: string }
interface Item { id: string; kind: string; title: string; ad: string; t: string | null; note: string | null; remind: boolean }

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const me = await requireMe();
  const sp = await searchParams;

  const { today, holidays, leave, items, reminders } = await db(me, async (d) => {
    const today = (await d.one<{ ad: string }>(`select app.kathmandu_date(now())::text as ad`))!.ad;
    const now = { y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) };
    const y = Number(sp.y) || now.y;
    const m = Number(sp.m) || now.m;
    const first = `${y}-${pad(m)}-01`;
    const last = `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
    return {
      today,
      _y: y, _m: m, _first: first, _last: last,
      holidays: await d.query<Holiday>(
        `select holiday_ad::text as ad, name_en, scope, app.holiday_policy_approved(fiscal_year) as approved
           from holiday_calendar where holiday_ad between $1 and $2 order by holiday_ad`, [first, last]),
      leave: await d.query<Leave>(
        `select lt.name_en, r.start_ad::text as s, r.end_ad::text as e
           from leave_requests r join leave_types lt on lt.id = r.leave_type_id
          where r.user_id = auth.uid() and r.status = 'approved' and r.start_ad <= $2 and r.end_ad >= $1`, [first, last]),
      items: await d.query<Item>(
        `select id, kind, title, at_date::text as ad, at_time::text as t, note, remind
           from personal_calendar_items where user_id = auth.uid() and at_date between $1 and $2
          order by at_date, at_time nulls first`, [first, last]),
      reminders: await d.query<Item>(
        `select id, kind, title, at_date::text as ad, at_time::text as t, note, remind
           from personal_calendar_items where user_id = auth.uid() and remind and at_date >= app.kathmandu_date(now())
          order by at_date, at_time nulls first limit 12`),
    } as const;
  });

  const y = Number(sp.y) || Number(today.slice(0, 4));
  const m = Number(sp.m) || Number(today.slice(5, 7));
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  const isCurrentMonth = y === Number(today.slice(0, 4)) && m === Number(today.slice(5, 7));
  const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  // Index data by day-of-month.
  const holByDay = new Map<number, Holiday[]>();
  for (const h of holidays) { const day = Number(h.ad.slice(8, 10)); (holByDay.get(day) ?? holByDay.set(day, []).get(day)!).push(h); }
  const itemsByDay = new Map<number, Item[]>();
  for (const it of items) { const day = Number(it.ad.slice(8, 10)); (itemsByDay.get(day) ?? itemsByDay.set(day, []).get(day)!).push(it); }
  const leaveDays = new Set<number>();
  for (const l of leave) {
    for (let day = 1; day <= daysInMonth; day++) {
      const ds = `${y}-${pad(m)}-${pad(day)}`;
      if (ds >= l.s && ds <= l.e) leaveDays.add(day);
    }
  }

  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let day = 1; day <= daysInMonth; day++) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <>
      <div className="spread">
        <h1>Calendar</h1>
        <div className="row">
          <Link className="btn small secondary" href={`/calendar?y=${prev.y}&m=${prev.m}`}>← {MONTHS[prev.m - 1].slice(0, 3)}</Link>
          <strong style={{ minWidth: 150, textAlign: 'center' }}>{MONTHS[m - 1]} {y}</strong>
          <Link className="btn small secondary" href={`/calendar?y=${next.y}&m=${next.m}`}>{MONTHS[next.m - 1].slice(0, 3)} →</Link>
          {!isCurrentMonth && <Link className="btn small" href="/calendar">Today</Link>}
        </div>
      </div>

      <div className="card" style={{ overflowX: 'auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, minWidth: 640 }}>
          {DOW.map((d, i) => (
            <div key={d} className="small muted" style={{ textAlign: 'center', fontWeight: 600, padding: '4px 0', color: i === 6 ? 'var(--warn, #b45309)' : undefined }}>{d}</div>
          ))}
          {cells.map((day, i) => {
            if (day == null) return <div key={`b${i}`} />;
            const ds = `${y}-${pad(m)}-${pad(day)}`;
            const isToday = ds === today;
            const isSat = (firstDow + day - 1) % 7 === 6;
            const hols = holByDay.get(day) ?? [];
            const its = itemsByDay.get(day) ?? [];
            const onLeave = leaveDays.has(day);
            const dayHoliday = hols.length > 0;
            return (
              <div key={day} style={{
                border: isToday ? '2px solid var(--accent, #2563eb)' : '1px solid var(--line)',
                borderRadius: 6, minHeight: 86, padding: 6,
                background: dayHoliday || isSat ? 'var(--warn-bg, #fff7ed)' : onLeave ? 'var(--ok-bg, #f0fdf4)' : undefined,
              }}>
                <div className="small" style={{ fontWeight: isToday ? 700 : 500 }}>{day}</div>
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
          Orange = holiday or Saturday; green = your approved leave; <span style={{ color: 'var(--accent,#2563eb)' }}>blue outline</span> = today.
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
              <input name="at_date" type="date" required defaultValue={`${y}-${pad(m)}-${pad(Math.min(Number(today.slice(8, 10)) || 1, daysInMonth))}`} aria-label="Date" />
              <input name="at_time" type="time" aria-label="Time (optional)" />
            </div>
            <input name="title" type="text" required maxLength={120} placeholder="Title (e.g. Client call, Submit report)" />
            <input name="note" type="text" maxLength={300} placeholder="Note (optional)" />
            <label className="small"><input type="checkbox" name="remind" value="1" /> Remind me (show in upcoming reminders)</label>
            <Submit className="btn small" testId="add-calendar-item">Add</Submit>
          </ActionForm>
        </div>

        <div className="card">
          <h2>Upcoming reminders <span className="badge">{reminders.length}</span></h2>
          {reminders.length === 0 ? <p className="muted">No upcoming reminders.</p> : reminders.map((r) => (
            <div key={r.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '6px 0' }}>
              <div className="small">🔔 <strong>{r.title}</strong><div className="muted">{fmtAdShort(r.ad)}{r.t ? ' · ' + r.t.slice(0, 5) : ''}{r.note ? ' · ' + r.note : ''}</div></div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h2>{MONTHS[m - 1]} items</h2>
        {items.length === 0 ? <p className="muted">Nothing this month.</p> : items.map((it) => (
          <div key={it.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
            <div className="small">
              {it.kind === 'reminder' ? '🔔' : '📌'} <strong>{it.title}</strong>
              <div className="muted">{fmtAdShort(it.ad)}{it.t ? ' · ' + it.t.slice(0, 5) : ''}{it.remind ? ' · reminder on' : ''}{it.note ? ' · ' + it.note : ''}</div>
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
