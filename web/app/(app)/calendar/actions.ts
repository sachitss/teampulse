'use server';
import { revalidatePath } from 'next/cache';
import { requireMe, db } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import type { ActionResult } from '@/components/action-form';

export async function addItemAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  const kind = f.get('kind') === 'reminder' ? 'reminder' : 'appointment';
  const title = String(f.get('title') ?? '').trim();
  const at_date = String(f.get('at_date') ?? '');
  const at_time = String(f.get('at_time') ?? '').trim() || null;
  const note = String(f.get('note') ?? '').trim() || null;
  const remind = f.get('remind') != null || kind === 'reminder';
  if (!title) return { error: 'Please give it a title.' };
  if (!at_date) return { error: 'Please pick a date.' };
  try {
    await db(me, (d) => d.query(
      `insert into personal_calendar_items (user_id, kind, title, at_date, at_time, note, remind)
       values (auth.uid(), $1, $2, $3, $4, $5, $6)`,
      [kind, title, at_date, at_time, note, remind]));
    revalidatePath('/calendar');
    return { ok: kind === 'reminder' ? 'Reminder added.' : 'Appointment added.' };
  } catch (e) { return { error: friendlyError(e) }; }
}

export async function deleteItemAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  try {
    await db(me, (d) => d.query(`delete from personal_calendar_items where id = $1 and user_id = auth.uid()`, [String(f.get('id'))]));
    revalidatePath('/calendar');
    return { ok: 'Removed.' };
  } catch (e) { return { error: friendlyError(e) }; }
}
