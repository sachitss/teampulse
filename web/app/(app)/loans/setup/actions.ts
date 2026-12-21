'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMe, db, isHr, isAdmin } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { rupeesToPaisa, percentToBp } from '@/lib/money';
import type { ActionResult } from '@/components/action-form';

export async function saveLoanPolicyAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Only an admin can set the loan policy.' };
  const schema = z.object({
    max_active_loans: z.coerce.number().int().min(1).max(10),
    min_service_months: z.coerce.number().int().min(0).max(120),
    allow_during_probation: z.coerce.boolean().optional(),
    recover_on_exit: z.coerce.boolean().optional(),
    confirm: z.coerce.boolean().optional(),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const capBp = percentToBp(f.get('max_deduction_pct'));
  if (!p.success || capBp == null || capBp > 10000) return { error: 'Please check the values (deduction cap is a percent of gross).' };
  try {
    await db(me, (d) => d.query(
      `update loan_policy set max_deduction_bp_of_gross = $1, max_active_loans = $2, min_service_months = $3,
         allow_during_probation = $4, recover_on_exit = $5,
         status = case when $6 then 'confirmed' else 'to_confirm' end,
         confirmed_by = case when $6 then auth.uid() else null end,
         confirmed_at = case when $6 then now() else null end
       where id`,
      [capBp, p.data.max_active_loans, p.data.min_service_months,
       f.get('allow_during_probation') === '1', f.get('recover_on_exit') === '1', f.get('confirm') === '1']));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/loans/setup');
  return { ok: 'Loan policy saved.' };
}

export async function saveLoanTypeAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can manage loan types.' };
  const schema = z.object({
    id: z.string().uuid().or(z.literal('')).optional(),
    code: z.string().trim().regex(/^[a-z_]+$/, 'Use lowercase letters and underscores.'),
    name_en: z.string().trim().min(2).max(80),
    max_instalments: z.coerce.number().int().min(1).max(120),
    interest_method: z.enum(['none', 'flat', 'reducing']),
    max_months_of_basic: z.string().trim().optional(),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Please check the loan type.' };
  const interestBp = p.data.interest_method === 'none' ? 0 : (percentToBp(f.get('default_interest_pct')) ?? 0);
  const maxPrincipal = rupeesToPaisa(f.get('max_principal'));
  const maxMonths = p.data.max_months_of_basic && /^\d+(\.\d{1,2})?$/.test(p.data.max_months_of_basic) ? Number(p.data.max_months_of_basic) : null;
  try {
    await db(me, async (d) => {
      if (p.data.id) {
        await d.query(
          `update loan_types set name_en = $2, max_instalments = $3, interest_method = $4, default_interest_bp = $5,
             max_principal_paisa = $6, max_months_of_basic = $7 where id = $1`,
          [p.data.id, p.data.name_en, p.data.max_instalments, p.data.interest_method, interestBp, maxPrincipal, maxMonths]);
      } else {
        await d.query(
          `insert into loan_types (code, name_en, max_instalments, interest_method, default_interest_bp, max_principal_paisa, max_months_of_basic)
           values ($1,$2,$3,$4,$5,$6,$7)`,
          [p.data.code, p.data.name_en, p.data.max_instalments, p.data.interest_method, interestBp, maxPrincipal, maxMonths]);
      }
    });
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/loans/setup');
  return { ok: 'Loan type saved.' };
}

export async function toggleLoanTypeAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can do that.' };
  const id = z.string().uuid().safeParse(f.get('id'));
  if (!id.success) return { error: 'Please try again.' };
  try {
    await db(me, (d) => d.query(`update loan_types set active = not active where id = $1`, [id.data]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/loans/setup');
  return { ok: 'Updated.' };
}
