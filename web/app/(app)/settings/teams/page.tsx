import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireMe, db, isAdmin } from '@/lib/me';
import { ActionForm, Submit } from '@/components/action-form';
import { createTeamAction, renameTeamAction, deleteTeamAction } from './actions';

export const metadata = { title: 'Teams' };

type TeamRow = { id: string; name: string; is_demo: boolean; members: number };

export default async function Teams() {
  const me = await requireMe();
  if (!isAdmin(me)) redirect('/today');
  const teams = await db(me, (d) => d.query<TeamRow>(
    `select t.id, t.name, t.is_demo,
            (select count(*) from profiles p where p.team_id = t.id and p.active)::int as members
       from teams t order by t.name`));

  return (
    <>
      <p className="small"><Link href="/settings">← Settings</Link></p>
      <h1>Teams</h1>
      <p className="muted">Teams are the groups you assign people to on their record (for example BIM, Engineering, Admin). Teams you add here appear in the Team dropdown when you add or edit an employee.</p>

      <div className="card">
        <h2>Add a team</h2>
        <ActionForm action={createTeamAction} resetOnOk>
          <div className="field"><label htmlFor="team-name">Team name</label>
            <input id="team-name" name="name" placeholder="e.g. BIM" required minLength={2} maxLength={60} /></div>
          <Submit testId="add-team">Add team</Submit>
        </ActionForm>
      </div>

      <div className="card table-wrap">
        <h2>Current teams</h2>
        {teams.length === 0 ? (
          <p className="muted">No teams yet. Add your first one above.</p>
        ) : (
          <table>
            <thead><tr><th>Team</th><th>Members</th><th aria-label="Actions"></th></tr></thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.id}>
                  <td>
                    <ActionForm action={renameTeamAction} className="row">
                      <input type="hidden" name="id" value={t.id} />
                      <input name="name" defaultValue={t.name} aria-label="Team name" minLength={2} maxLength={60} required style={{ maxWidth: 220 }} />
                      <Submit className="btn small" testId="rename-team">Rename</Submit>
                      {t.is_demo && <span className="badge grey">demo</span>}
                    </ActionForm>
                  </td>
                  <td>{t.members}</td>
                  <td style={{ textAlign: 'right' }}>
                    <ActionForm action={deleteTeamAction}>
                      <input type="hidden" name="id" value={t.id} />
                      <Submit className="btn small danger" testId="delete-team">Remove</Submit>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="small muted" style={{ marginTop: 12 }}>Removing a team does not delete anyone — the people in it simply have no team until you reassign them.</p>
      </div>
    </>
  );
}
