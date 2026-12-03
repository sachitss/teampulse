'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMe, db, isAdmin } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import type { ActionResult } from '@/components/action-form';

const teamName = z.string().trim().min(2).max(60);

// Postgres unique_violation → a message that names the real cause.
function teamError(e: unknown): string {
  if ((e as { code?: string })?.code === '23505') return 'A team with that name already exists.';
  return friendlyError(e);
}

export async function createTeamAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Only an admin can manage teams.' };
  const name = teamName.safeParse(f.get('name'));
  if (!name.success) return { error: 'Enter a team name (2–60 characters).' };
  try {
    await db(me, (d) => d.query(`insert into teams (name) values ($1)`, [name.data]));
    revalidatePath('/settings/teams');
    return { ok: `Team “${name.data}” added.` };
  } catch (e) { return { error: teamError(e) }; }
}

export async function renameTeamAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Only an admin can manage teams.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  const name = teamName.safeParse(f.get('name'));
  if (!id.success || !name.success) return { error: 'Enter a team name (2–60 characters).' };
  try {
    await db(me, (d) => d.query(`update teams set name = $2 where id = $1`, [id.data, name.data]));
    revalidatePath('/settings/teams');
    return { ok: 'Renamed.' };
  } catch (e) { return { error: teamError(e) }; }
}

export async function deleteTeamAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Only an admin can manage teams.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  if (!id.success) return { error: 'Please try again.' };
  try {
    // profiles.team_id is ON DELETE SET NULL, so members simply become unassigned.
    await db(me, (d) => d.query(`delete from teams where id = $1`, [id.data]));
    revalidatePath('/settings/teams');
    return { ok: 'Team removed. Anyone who was in it now has no team.' };
  } catch (e) { return { error: teamError(e) }; }
}
