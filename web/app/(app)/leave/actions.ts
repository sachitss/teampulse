'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireMe, db } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import type { ActionResult } from '@/components/action-form';

const HALF = new Set(['none', 'first_half', 'second_half']);
const DECISIONS: Record<string, string> = { approved: 'approved', rejected: 'rejected', documents_requested: 'documents_requested' };

/** Employee files a leave request for themselves. Working days are computed server-side,
 *  excluding weekly offs and public holidays that apply to the person. */
export async function requestLeaveAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  const typeId = String(f.get('leave_type_id') ?? '');
  const start = String(f.get('start_ad') ?? '');
  const end = String(f.get('end_ad') ?? '');
  const halfDay = String(f.get('half_day') ?? 'none');
  const reason = String(f.get('reason') ?? '').trim();

  if (!/^[0-9a-f-]{36}$/.test(typeId)) return { error: 'Choose a leave type.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return { error: 'Choose a start and end date.' };
  if (end < start) return { error: 'The end date can’t be before the start date.' };
  if (!HALF.has(halfDay)) return { error: 'Invalid half-day option.' };
  if (halfDay !== 'none' && start !== end) return { error: 'A half day can only be taken on a single date.' };

  try {
    const result = await db(me, async (d) => {
      // Count working days in range for this person (holidays/weekly-offs excluded).
      const wd = await d.one<{ n: number }>(
        `select count(*)::int as n from generate_series($1::date, $2::date, interval '1 day') g
          where not app.is_holiday_for(auth.uid(), g::date)`, [start, end]);
      let days = wd?.n ?? 0;
      if (halfDay !== 'none') days = days > 0 ? 0.5 : 0;
      if (days <= 0) return { error: 'Those dates are all holidays or weekly offs — no working days to request.' } as ActionResult;

      await d.query(
        `insert into leave_requests (user_id, leave_type_id, start_ad, end_ad, half_day, days, reason, status)
         values (auth.uid(), $1, $2, $3, $4::half_day, $5, nullif($6, ''), 'pending')`,
        [typeId, start, end, halfDay, days, reason]);
      return null;
    });
    if (result?.error) return result;
  } catch (e) { return { error: friendlyError(e) }; }

  revalidatePath('/leave');
  return { ok: 'Leave request submitted. Your manager will review it.' };
}

/** Employee cancels their own request while it is still pending. */
export async function cancelLeaveAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  try {
    const rows = await db(me, (d) => d.query(
      `update leave_requests set status = 'cancelled'
        where id = $1 and user_id = auth.uid() and status in ('pending', 'documents_requested') returning id`,
      [String(f.get('id'))]));
    if (rows.length === 0) return { error: 'This request can no longer be cancelled.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/leave');
  redirect('/leave?done=cancelled');
}

/** Manager / HR / admin decides a request. The database sets decided_by/decided_at and
 *  enforces who may decide and the statutory-leave rules; we just set the transition. */
export async function decideLeaveAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  const to = DECISIONS[String(f.get('to') ?? '')];
  if (!to) return { error: 'Unknown decision.' };
  const comment = String(f.get('comment') ?? '').trim();
  const override = String(f.get('hr_override_reason') ?? '').trim();
  try {
    const rows = await db(me, (d) => d.query(
      `update leave_requests
          set status = $2, decision_comment = nullif($3, ''), hr_override_reason = nullif($4, '')
        where id = $1 and status in ('pending', 'documents_requested') returning id`,
      [String(f.get('id')), to, comment, override]));
    if (rows.length === 0) return { error: 'This request was already decided, or you can’t decide it.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/leave');
  redirect(`/leave?done=${to}`);
}
