'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { rupeesToPaisa } from '@/lib/money';
import { generateAttendance, calculateRun } from '@/lib/payroll/engine';
import type { ActionResult } from '@/components/action-form';

export async function createRunAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can start a payroll run.' };
  // The picker submits "<bs_year>.<bs_month>" in one field.
  const m = /^(\d{4})\.(\d{1,2})$/.exec(String(f.get('run') ?? ''));
  if (!m) return { error: 'Please pick a month.' };
  const bsYear = Number(m[1]), bsMonth = Number(m[2]);
  if (bsMonth < 1 || bsMonth > 12) return { error: 'Please pick a month.' };
  let runId: string;
  try {
    const row = await db(me, (d) => d.one<{ id: string }>(
      `insert into payroll_runs (bs_year, bs_month) values ($1,$2) returning id`, [bsYear, bsMonth]));
    runId = row!.id;
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/payroll');
  redirect(`/payroll/${runId}`);
}

export async function generateAttendanceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can do that.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  if (!id.success) return { error: 'Please try again.' };
  try {
    const n = await db(me, (d) => generateAttendance(d, id.data));
    revalidatePath(`/payroll/${id.data}`);
    return { ok: `Attendance drafted for ${n} employee(s). Review it, then calculate.` };
  } catch (e) { return { error: friendlyError(e) }; }
}

export async function calculateRunAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can do that.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  if (!id.success) return { error: 'Please try again.' };
  try {
    const t = await db(me, (d) => calculateRun(d, id.data));
    revalidatePath(`/payroll/${id.data}`);
    return { ok: `Calculated ${t.employees} payslip(s)${t.flagged ? `, ${t.flagged} with a flag to check` : ''}.` };
  } catch (e) { return { error: friendlyError(e) }; }
}

async function setStatus(f: FormData, to: string, from: string, needsAdmin = false): Promise<ActionResult> {
  const me = await requireMe();
  if (needsAdmin ? !isAdmin(me) : !isHr(me)) return { error: needsAdmin ? 'Only an admin can approve payroll.' : 'Only HR or an admin can do that.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  if (!id.success) return { error: 'Please try again.' };
  try {
    const rows = await db(me, (d) => d.query(
      `update payroll_runs set status = $2 where id = $1 and status = $3 returning id`, [id.data, to, from]));
    if (rows.length === 0) return { error: 'This run changed in the meantime.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/payroll/${id.data}`); revalidatePath('/payroll');
  return { ok: `Run ${to}.` };
}

export async function submitForReviewAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return setStatus(f, 'review', 'draft');
}
export async function reopenRunAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return setStatus(f, 'draft', 'review');
}
export async function approveRunAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return setStatus(f, 'approved', 'review', true);
}
export async function publishRunAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  return setStatus(f, 'published', 'approved');
}

export async function updateAttendanceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can edit attendance.' };
  const schema = z.object({
    run_id: z.string().uuid(),
    user_id: z.string().uuid(),
    bs_year: z.coerce.number().int(),
    bs_month: z.coerce.number().int().min(1).max(12),
    working_days: z.coerce.number().min(0).max(31),
    unpaid_leave_days: z.coerce.number().min(0).max(31),
    overtime_hours_approved: z.coerce.number().min(0).max(400),
    reviewed: z.coerce.boolean().optional(),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: 'Please check the numbers.' };
  try {
    await db(me, (d) => d.query(
      `update attendance_summaries set working_days = $3, unpaid_leave_days = $4, overtime_hours_approved = $5,
         status = case when $6 then 'reviewed' else status end,
         reviewed_by = case when $6 then auth.uid() else reviewed_by end,
         reviewed_at = case when $6 then now() else reviewed_at end
       where user_id = $1 and bs_year = $2 and bs_month = $7`,
      [p.data.user_id, p.data.bs_year, p.data.working_days, p.data.unpaid_leave_days, p.data.overtime_hours_approved,
       f.get('reviewed') === '1', p.data.bs_month]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/payroll/${p.data.run_id}/attendance`);
  return { ok: 'Saved.' };
}

export async function addAdjustmentAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can add an adjustment.' };
  const schema = z.object({
    run_id: z.string().uuid(),
    user_id: z.string().uuid(),
    kind: z.enum(['addition', 'deduction']),
    taxable: z.coerce.boolean().optional(),
    reason: z.string().trim().min(3).max(200),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const amount = rupeesToPaisa(f.get('amount'));
  if (!p.success || amount == null || amount <= 0) return { error: 'Please give an amount and a reason.' };
  try {
    await db(me, (d) => d.query(
      `insert into payroll_adjustments (run_id, user_id, kind, amount_paisa, taxable, reason, created_by)
       values ($1,$2,$3,$4,$5,$6, auth.uid())`,
      [p.data.run_id, p.data.user_id, p.data.kind, amount, f.get('taxable') === '1', p.data.reason]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/payroll/${p.data.run_id}`);
  return { ok: 'Adjustment added. Recalculate to apply it.' };
}
