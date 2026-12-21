'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { rupeesToPaisa } from '@/lib/money';
import type { ActionResult } from '@/components/action-form';

// The first BS month strictly after today — where repayment starts by default.
async function nextBsMonth(d: Parameters<Parameters<typeof db>[1]>[0]): Promise<{ y: number; m: number }> {
  const r = await d.one<{ bs_year: number; bs_month: number }>(
    `select bs_year, bs_month from bs_calendar_months
      where ad_start > app.kathmandu_date(now()) order by ad_start limit 1`);
  if (!r) throw new Error('The BS calendar does not reach far enough to schedule a loan.');
  return { y: r.bs_year, m: r.bs_month };
}

export async function requestLoanAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  const schema = z.object({
    user_id: z.string().uuid().optional(),
    loan_type_id: z.string().uuid(),
    instalments: z.coerce.number().int().min(1).max(120),
    purpose: z.string().trim().min(3).max(500),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const principal = rupeesToPaisa(f.get('principal'));
  if (!p.success || principal == null || principal <= 0) return { error: 'Please check the amount, instalments and purpose.' };
  // Employees may only request for themselves; HR may enter for anyone.
  const forUser = p.data.user_id && isHr(me) ? p.data.user_id : me.id;
  try {
    await db(me, async (d) => {
      const when = await nextBsMonth(d);
      await d.query(
        `insert into employee_loans (user_id, loan_type_id, principal_paisa, instalments, first_bs_year, first_bs_month, purpose)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [forUser, p.data.loan_type_id, principal, p.data.instalments, when.y, when.m, p.data.purpose]);
    });
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/loans');
  redirect('/loans?done=requested');
}

export async function decideLoanAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Only an admin (with two-factor) can decide a loan.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  const decision = f.get('decision') === 'approved' ? 'approved' : 'rejected';
  const note = String(f.get('note') ?? '').trim() || null;
  if (!id.success) return { error: 'Please try again.' };
  try {
    const rows = await db(me, (d) => d.query(
      `update employee_loans set status = $2, decision_note = $3 where id = $1 and status = 'requested' returning id`,
      [id.data, decision, note]));
    if (rows.length === 0) return { error: 'This request was already decided, or you cannot decide it.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/loans'); revalidatePath(`/loans/${id.data}`);
  redirect(`/loans/${id.data}?done=${decision}`);
}

export async function disburseLoanAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin records a disbursement.' };
  const schema = z.object({
    id: z.string().uuid(),
    disbursed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    ref: z.string().trim().max(120).optional(),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: 'Please give the disbursement date.' };
  try {
    const rows = await db(me, (d) => d.query(
      `update employee_loans set status = 'active', disbursed_on = $2, disbursement_ref = $3
        where id = $1 and status = 'approved' returning id`,
      [p.data.id, p.data.disbursed_on, p.data.ref || null]));
    if (rows.length === 0) return { error: 'This loan is not awaiting disbursement.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/loans/${p.data.id}`);
  redirect(`/loans/${p.data.id}?done=disbursed`);
}

export async function cancelLoanAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  const id = z.string().uuid().safeParse(f.get('id'));
  if (!id.success) return { error: 'Please try again.' };
  try {
    const rows = await db(me, (d) => d.query(
      `update employee_loans set status = 'cancelled' where id = $1 and status in ('requested','approved') returning id`,
      [id.data]));
    if (rows.length === 0) return { error: 'This loan can no longer be cancelled.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/loans'); revalidatePath(`/loans/${id.data}`);
  redirect(`/loans?done=cancelled`);
}

export async function writeOffLoanAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Only an admin can write off a loan.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  const note = String(f.get('note') ?? '').trim();
  if (!id.success || note.length < 3) return { error: 'A write-off needs a reason.' };
  try {
    await db(me, (d) => d.query(
      `update employee_loans set status = 'written_off', decision_note = $2 where id = $1 and status = 'active'`,
      [id.data, note]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/loans/${id.data}`);
  redirect(`/loans/${id.data}?done=written_off`);
}

export async function deferInstalmentAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR can defer an instalment.' };
  const id = z.string().uuid().safeParse(f.get('schedule_id'));
  const loanId = z.string().uuid().safeParse(f.get('loan_id'));
  const note = String(f.get('note') ?? '').trim() || 'Deferred by HR';
  if (!id.success || !loanId.success) return { error: 'Please try again.' };
  try {
    await db(me, (d) => d.query(
      `update loan_schedule set status = 'deferred', note = $2 where id = $1 and status = 'planned'`,
      [id.data, note]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/loans/${loanId.data}`);
  return { ok: 'Instalment deferred to after the schedule ends.' };
}
