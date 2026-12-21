'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMe, db, isHr } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { rupeesToPaisa } from '@/lib/money';
import type { ActionResult } from '@/components/action-form';

export async function saveGradeAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can manage pay grades.' };
  const schema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]+$/, 'Letters, numbers, - and _ only.'),
    name: z.string().trim().min(2).max(80),
    effective_from_ad: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const min = rupeesToPaisa(f.get('basic_min'));
  const max = rupeesToPaisa(f.get('basic_max'));
  if (!p.success || min == null || max == null || max < min) return { error: 'Check the grade code, name and basic range.' };
  try {
    await db(me, (d) => d.query(
      `insert into pay_grades (code, name, effective_from_ad, basic_min_paisa, basic_max_paisa) values ($1,$2,$3,$4,$5)`,
      [p.data.code, p.data.name, p.data.effective_from_ad, min, max]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/pay/grades');
  return { ok: 'Pay grade added.' };
}

export async function saveBenefitTypeAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can manage benefit types.' };
  const schema = z.object({
    code: z.string().trim().regex(/^[a-z_]+$/, 'Lowercase letters and underscores only.'),
    name_en: z.string().trim().min(2).max(80),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Please check the benefit type.' };
  try {
    await db(me, (d) => d.query(`insert into benefit_types (code, name_en, taxable) values ($1,$2,$3)`,
      [p.data.code, p.data.name_en, f.get('taxable') === '1']));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/pay/grades');
  return { ok: 'Benefit type added.' };
}
