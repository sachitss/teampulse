'use client';
import { useState } from 'react';
import { addTeamNamed } from '../settings/teams/actions';

type Option = { id: string; name: string };

// The Team field on the employee form, with an inline "+ New" shortcut so an admin
// can create a team without leaving the page. The <select> still submits with the
// surrounding person form as team_id.
export function TeamField({ teams: initial, value, canAdmin }: {
  teams: Option[]; value?: string | null; canAdmin: boolean;
}) {
  const [teams, setTeams] = useState(initial);
  const [sel, setSel] = useState(value ?? '');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function add() {
    const n = name.trim();
    if (n.length < 2) { setErr('Enter a team name (at least 2 characters).'); return; }
    setBusy(true); setErr(null);
    try {
      const r = await addTeamNamed(n);
      if ('error' in r) { setErr(r.error); return; }
      setTeams((list) => list.some((t) => t.id === r.id) ? list : [...list, r].sort((a, b) => a.name.localeCompare(b.name)));
      setSel(r.id);
      setName(''); setAdding(false);
    } catch {
      setErr('Could not add the team. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function cancel() { setAdding(false); setName(''); setErr(null); }

  return (
    <div className="field">
      <label htmlFor="team_id">Team</label>
      <div className="row">
        <select id="team_id" name="team_id" value={sel} onChange={(e) => setSel(e.target.value)} style={{ flex: 1 }}>
          <option value="">—</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {canAdmin && !adding && (
          <button type="button" className="btn small secondary" onClick={() => { setErr(null); setAdding(true); }}>+ New</button>
        )}
      </div>
      {adding && (
        <div className="row" style={{ marginTop: 6 }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New team name"
            maxLength={60}
            autoFocus
            style={{ flex: 1 }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); add(); }
              if (e.key === 'Escape') { cancel(); }
            }}
          />
          <button type="button" className="btn small" onClick={add} disabled={busy}>{busy ? '…' : 'Add'}</button>
          <button type="button" className="btn small secondary" onClick={cancel} disabled={busy}>Cancel</button>
        </div>
      )}
      {err && <p className="notice bad small" role="alert" style={{ marginTop: 6 }}>{err}</p>}
    </div>
  );
}
