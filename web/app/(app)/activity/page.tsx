import { redirect } from 'next/navigation';
import { requireMe, db, isAdmin } from '@/lib/me';
import { fmtTime, fmtAdShort, minutesHm } from '@/lib/format';

export const metadata = { title: 'Activity' };

const hm = (secs: number) => minutesHm(Math.round(secs / 60));

export default async function Activity({ searchParams }: { searchParams: Promise<{ emp?: string; date?: string }> }) {
  const me = await requireMe();
  if (!isAdmin(me)) redirect('/today');
  const sp = await searchParams;

  const people = await db(me, (d) => d.query<{ id: string; full_name: string }>(
    `select id, full_name from profiles where active order by full_name`));
  const today = await db(me, (d) => d.one<{ today: string }>(`select app.kathmandu_date(now())::text as today`));
  const emp = sp.emp && people.some((p) => p.id === sp.emp) ? sp.emp : people[0]?.id;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? '') ? sp.date! : today!.today;

  let shots: { id: string; captured_at: string }[] = [];
  let apps: { app_name: string; secs: number }[] = [];
  let webs: { domain: string; secs: number }[] = [];
  let input: { keys: number; mouse: number; active_s: number } | null = null;
  let idle = 0;
  if (emp) {
    [shots, apps, webs, input, idle] = await db(me, async (d) => {
      const shots = await d.query<{ id: string; captured_at: string }>(
        `select id, captured_at from screenshots
          where user_id = $1 and status = 'stored' and app.kathmandu_date(captured_at) = $2::date
          order by captured_at`, [emp, date]);
      const apps = await d.query<{ app_name: string; secs: number }>(
        `select app_name, sum(extract(epoch from (ended_at - started_at)))::int as secs
           from app_events where user_id = $1 and app.kathmandu_date(started_at) = $2::date
          group by app_name order by secs desc limit 12`, [emp, date]);
      const webs = await d.query<{ domain: string; secs: number }>(
        `select domain, sum(extract(epoch from (ended_at - started_at)))::int as secs
           from web_events where user_id = $1 and app.kathmandu_date(started_at) = $2::date
          group by domain order by secs desc limit 12`, [emp, date]);
      const input = await d.one<{ keys: number; mouse: number; active_s: number }>(
        `select coalesce(sum(key_events),0)::int as keys, coalesce(sum(mouse_events),0)::int as mouse,
                coalesce(sum(case when active then window_seconds else 0 end),0)::int as active_s
           from input_metrics where user_id = $1 and app.kathmandu_date(recorded_at) = $2::date`, [emp, date]);
      const idleRow = await d.one<{ idle_s: number }>(
        `select coalesce(sum(extract(epoch from (ended_at - started_at))),0)::int as idle_s
           from idle_events where user_id = $1 and app.kathmandu_date(started_at) = $2::date`, [emp, date]);
      return [shots, apps, webs, input, idleRow?.idle_s ?? 0] as const;
    });
  }

  const nothing = shots.length === 0 && apps.length === 0 && webs.length === 0 && (input?.active_s ?? 0) === 0;

  return (
    <>
      <div className="spread"><div><h1>Activity</h1><p className="muted">Screenshots and app / website activity are visible to admins only.</p></div></div>

      <form className="card" method="get">
        <div className="row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label style={{ flex: 1, minWidth: 200 }}>Employee
            <select name="emp" defaultValue={emp ?? ''}>
              {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          </label>
          <label>Day<input type="date" name="date" defaultValue={date} /></label>
          <button className="btn">View</button>
        </div>
        <p className="small muted" style={{ marginTop: 8 }}>{fmtAdShort(date)}</p>
      </form>

      {nothing ? (
        <div className="card"><p className="muted">No activity recorded for this day.</p>
          <p className="small muted">Activity and screenshots appear once the monitoring agent is installed on the person’s computer and they have consented. Manual timer entries still appear on the timesheet.</p>
        </div>
      ) : (
        <>
          <div className="card">
            <h2>Screenshots <span className="small muted">({shots.length})</span></h2>
            {shots.length === 0 ? <p className="muted">None captured this day.</p> : (
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                {shots.map((s) => (
                  <a key={s.id} href={`/activity/shot/${s.id}`} target="_blank" rel="noreferrer"
                     style={{ display: 'block', width: 200 }}>
                    <img src={`/activity/shot/${s.id}`} alt="" loading="lazy"
                         style={{ width: 200, height: 125, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border, #ddd)' }} />
                    <span className="small muted">{fmtTime(s.captured_at)}</span>
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
            <div className="card table-wrap" style={{ flex: 1, minWidth: 280 }}>
              <h2>Applications</h2>
              {apps.length === 0 ? <p className="muted">None.</p> : (
                <table><thead><tr><th>App</th><th>Time</th></tr></thead>
                  <tbody>{apps.map((a) => <tr key={a.app_name}><td>{a.app_name}</td><td>{hm(a.secs)}</td></tr>)}</tbody></table>
              )}
            </div>
            <div className="card table-wrap" style={{ flex: 1, minWidth: 280 }}>
              <h2>Websites</h2>
              {webs.length === 0 ? <p className="muted">None.</p> : (
                <table><thead><tr><th>Domain</th><th>Time</th></tr></thead>
                  <tbody>{webs.map((w) => <tr key={w.domain}><td>{w.domain}</td><td>{hm(w.secs)}</td></tr>)}</tbody></table>
              )}
            </div>
          </div>

          <div className="card">
            <h2>Input & idle</h2>
            <p className="muted">Active input time {hm(input?.active_s ?? 0)} · idle {hm(idle)} · {input?.keys ?? 0} key events · {input?.mouse ?? 0} mouse events (counts only — never what was typed).</p>
          </div>
        </>
      )}
    </>
  );
}
