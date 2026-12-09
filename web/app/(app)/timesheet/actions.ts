'use server';
import { revalidatePath } from 'next/cache';
import { requireMe, db } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { submitMonth, requestAdjustment, cancelAdjustment } from '@/lib/timesheet';
import { isManagerOrAbove } from '@/lib/me';
import type { ActionResult } from '@/components/action-form';

export async function submitAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  try {
    await db(me, (d) => submitMonth(d, Number(f.get('y')), Number(f.get('m'))));
    revalidatePath('/timesheet');
    return { ok: 'Submitted. Your manager will review it.' };
  } catch (e) {
    return { error: e instanceof Error && /already been submitted/.test(e.message) ? e.message : friendlyError(e) };
  }
}

export async function requestAdjustmentAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  // Only a manager/HR/admin may target someone else; everyone may adjust their own.
  const target = f.get('user') && isManagerOrAbove(me) ? String(f.get('user')) : me.id;
  const sign = f.get('direction') === 'deduct' ? -1 : 1;
  const minutes = sign * (Math.max(0, Number(f.get('hours')) || 0) * 60 + Math.max(0, Number(f.get('mins')) || 0));
  try {
    await db(me, (d) => requestAdjustment(d, { userId: target, ad: String(f.get('ad')), minutes, reason: String(f.get('reason') ?? '') }));
    revalidatePath('/timesheet');
    return { ok: 'Adjustment submitted for approval.' };
  } catch (e) {
    return { error: e instanceof Error && /(reason|minutes|24 hours|locked|non-zero)/i.test(e.message) ? e.message : friendlyError(e) };
  }
}

export async function cancelAdjustmentAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  try {
    await db(me, (d) => cancelAdjustment(d, String(f.get('id'))));
    revalidatePath('/timesheet');
    return { ok: 'Request withdrawn.' };
  } catch (e) { return { error: friendlyError(e) }; }
}
