'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMe, db, isHr } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { rupeesToPaisa, percentToBp } from '@/lib/money';
import type { ActionResult } from '@/components/action-form';

const FY = z.string().regex(/^\d{4}\/\d{2}$/);

export async function savePayrollRulesAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin (the accountant) can set payroll rules.' };
  const fy = FY.safeParse(f.get('fiscal_year'));
  if (!fy.success) return { error: 'Missing fiscal year.' };
  const confirm = f.get('confirm') === '1';
  try {
    await db(me, async (d) => {
      const keys = await d.query<{ rule_key: string; description: string }>(`select rule_key, description from payroll_rule_keys`);
      for (const k of keys) {
        const raw = f.get(`rk_${k.rule_key}`);
        if (raw == null) continue;
        const isText = k.rule_key === 'holiday_work_compensation';
        const valueText = isText ? String(raw) : null;
        const valueNumeric = isText ? null : (String(raw).trim() === '' ? null : Number(raw));
        if (!isText && (valueNumeric == null || Number.isNaN(valueNumeric))) continue;
        await d.query(
          `insert into payroll_rules (fiscal_year, rule_key, value_numeric, value_text, unit, description, status, confirmed_by, confirmed_at)
           values ($1,$2,$3,$4, coalesce((select unit from payroll_rules where fiscal_year=$1 and rule_key=$2), $7), $5,
                   case when $6 then 'confirmed' else 'to_confirm' end,
                   case when $6 then auth.uid() else null end, case when $6 then now() else null end)
           on conflict (fiscal_year, rule_key) do update set
             value_numeric = excluded.value_numeric, value_text = excluded.value_text, description = excluded.description,
             status = excluded.status, confirmed_by = excluded.confirmed_by, confirmed_at = excluded.confirmed_at`,
          [fy.data, k.rule_key, valueNumeric, valueText, k.description, confirm, 'number']);
      }
    });
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/payroll/setup');
  return { ok: confirm ? 'Rules saved and confirmed.' : 'Rules saved.' };
}

export async function saveTaxSlabAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only the accountant can set tax slabs.' };
  const schema = z.object({
    fiscal_year: FY,
    band: z.coerce.number().int().min(1).max(20),
    rate_pct: z.string(),
    is_sst_band: z.coerce.boolean().optional(),
    open_top: z.coerce.boolean().optional(),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  const lower = rupeesToPaisa(f.get('lower'));
  const upperRaw = f.get('upper');
  const open = f.get('open_top') === '1';
  const upper = open ? null : rupeesToPaisa(upperRaw);
  const rateBp = percentToBp(f.get('rate_pct'));
  if (!p.success || lower == null || rateBp == null || rateBp > 10000 || (!open && (upper == null || upper <= lower))) {
    return { error: 'Check the band: lower/upper amounts (NPR) and a rate 0–100%.' };
  }
  try {
    await db(me, (d) => d.query(
      `insert into tax_slabs (fiscal_year, band, lower_paisa, upper_paisa, rate_bp, is_sst_band, status)
       values ($1,$2,$3,$4,$5,$6,'to_confirm')
       on conflict (fiscal_year, band) do update set
         lower_paisa = excluded.lower_paisa, upper_paisa = excluded.upper_paisa, rate_bp = excluded.rate_bp,
         is_sst_band = excluded.is_sst_band, status = 'to_confirm', confirmed_by = null, confirmed_at = null`,
      [p.data.fiscal_year, p.data.band, lower, upper, rateBp, f.get('is_sst_band') === '1']));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/payroll/setup');
  return { ok: 'Tax band saved.' };
}

export async function deleteTaxSlabAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only the accountant can do that.' };
  const fy = FY.safeParse(f.get('fiscal_year'));
  const band = z.coerce.number().int().safeParse(f.get('band'));
  if (!fy.success || !band.success) return { error: 'Please try again.' };
  try {
    await db(me, (d) => d.query(`delete from tax_slabs where fiscal_year = $1 and band = $2`, [fy.data, band.data]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/payroll/setup');
  return { ok: 'Band removed.' };
}

export async function confirmTaxSlabsAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only the accountant can confirm tax slabs.' };
  const fy = FY.safeParse(f.get('fiscal_year'));
  if (!fy.success) return { error: 'Please try again.' };
  try {
    const ok = await db(me, async (d) => {
      const complete = await d.one<{ ok: boolean }>(`select app.tax_slabs_complete($1) as ok`, [fy.data]);
      if (!complete?.ok) return false;
      await d.query(`update tax_slabs set status = 'confirmed', confirmed_by = auth.uid(), confirmed_at = now() where fiscal_year = $1`, [fy.data]);
      return true;
    });
    if (!ok) return { error: 'The bands must be contiguous from 0 to an open-ended top band before they can be confirmed.' };
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/payroll/setup');
  return { ok: 'Tax slabs confirmed.' };
}

export async function saveAllowanceTypeAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isHr(me)) return { error: 'Only HR or an admin can manage allowance types.' };
  const schema = z.object({
    code: z.string().trim().regex(/^[a-z_]+$/, 'Use lowercase letters and underscores.'),
    name_en: z.string().trim().min(2).max(80),
  });
  const p = schema.safeParse(Object.fromEntries(f));
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Please check the allowance type.' };
  try {
    await db(me, (d) => d.query(
      `insert into allowance_types (code, name_en, part_of_basic, taxable, fixed_monthly)
       values ($1,$2,$3,$4,$5)`,
      [p.data.code, p.data.name_en, f.get('part_of_basic') === '1', f.get('taxable') === '1', f.get('fixed_monthly') === '1']));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/payroll/setup');
  return { ok: 'Allowance type added.' };
}
