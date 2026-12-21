'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMe, db, isHr } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { encrypt } from '@/lib/crypto';
import { rupeesToPaisa } from '@/lib/money';
import type { ActionResult } from '@/components/action-form';

const last4 = (s: string) => s.replace(/\s/g, '').slice(-4);

export async function addSalaryVersionAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can set salaries.' };
  const schema = z.object({
    user_id: z.string().uuid(),
    effective_from_ad: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    ssf_enrolled: z.coerce.boolean().optional(),
    reason: z.string().trim().min(3).max(200),
    pay_grade_id: z.string().uuid().or(z.literal('')).optional(),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const basic = rupeesToPaisa(f.get('basic'));
  if (!p.success || basic == null || basic <= 0) return { error: 'Please give a valid basic salary, date and reason.' };
  try {
    await db(me, async (d) => {
      const types = await d.query<{ id: string }>(`select id from allowance_types where active`);
      const rec = await d.one<{ id: string }>(
        `insert into salary_records (user_id, effective_from_ad, basic_paisa, ssf_enrolled, reason, pay_grade_id, created_by)
         values ($1,$2,$3,$4,$5,$6, auth.uid()) returning id`,
        [p.data.user_id, p.data.effective_from_ad, basic, f.get('ssf_enrolled') === '1', p.data.reason,
         p.data.pay_grade_id || null]);
      for (const t of types) {
        const amt = rupeesToPaisa(f.get(`allow_${t.id}`));
        if (amt && amt > 0) {
          await d.query(`insert into salary_allowances (salary_record_id, allowance_type_id, amount_paisa) values ($1,$2,$3)`,
            [rec!.id, t.id, amt]);
        }
      }
    });
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/pay/${p.data.user_id}`); revalidatePath('/pay');
  return { ok: 'New salary version saved.' };
}

export async function saveBankDetailsAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can edit bank details.' };
  const userId = z.string().uuid().safeParse(f.get('user_id'));
  if (!userId.success) return { error: 'Please try again.' };
  const pan = String(f.get('pan') ?? '').trim();
  const account = String(f.get('bank_account') ?? '').trim();
  const ssfNo = String(f.get('ssf_number') ?? '').trim();
  try {
    await db(me, (d) => d.query(
      `insert into employee_bank_details (user_id, pan_enc, pan_last4, bank_name, bank_branch, bank_account_enc, bank_account_last4, ssf_number_enc, updated_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8, auth.uid())
       on conflict (user_id) do update set
         pan_enc = coalesce(excluded.pan_enc, employee_bank_details.pan_enc),
         pan_last4 = coalesce(excluded.pan_last4, employee_bank_details.pan_last4),
         bank_name = excluded.bank_name, bank_branch = excluded.bank_branch,
         bank_account_enc = coalesce(excluded.bank_account_enc, employee_bank_details.bank_account_enc),
         bank_account_last4 = coalesce(excluded.bank_account_last4, employee_bank_details.bank_account_last4),
         ssf_number_enc = coalesce(excluded.ssf_number_enc, employee_bank_details.ssf_number_enc),
         updated_by = auth.uid()`,
      [userId.data,
       pan ? encrypt(pan) : null, pan ? last4(pan) : null,
       String(f.get('bank_name') ?? '').trim() || null, String(f.get('bank_branch') ?? '').trim() || null,
       account ? encrypt(account) : null, account ? last4(account) : null,
       ssfNo ? encrypt(ssfNo) : null]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/pay/${userId.data}`);
  return { ok: 'Bank details saved (identifiers are stored encrypted).' };
}

export async function addBenefitAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can add benefits.' };
  const schema = z.object({
    user_id: z.string().uuid(),
    benefit_type_id: z.string().uuid(),
    start_ad: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const annual = rupeesToPaisa(f.get('annual_value'));
  if (!p.success || annual == null) return { error: 'Please give the benefit and its annual value.' };
  try {
    await db(me, (d) => d.query(
      `insert into employee_benefits (user_id, benefit_type_id, annual_value_paisa, start_ad, note, created_by)
       values ($1,$2,$3,$4,$5, auth.uid())`,
      [p.data.user_id, p.data.benefit_type_id, annual, p.data.start_ad, String(f.get('note') ?? '').trim() || null]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath(`/pay/${p.data.user_id}`);
  return { ok: 'Benefit added.' };
}
