'use server';
import { revalidatePath } from 'next/cache';
import { requireMe, db, isAdmin } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import type { ActionResult } from '@/components/action-form';
import { PROVISIONAL_HOLIDAYS, PROVISIONAL_GAZETTE_REF } from '@/lib/holidays-provisional';

// Load (or top up) the firm's declared festivals into government_holidays as
// decision='observe'. Idempotent: existing (date, name) rows are left untouched,
// so re-running only adds missing ones and never overwrites an admin's later edit.
export async function loadProvisionalHolidaysAction(_: ActionResult, __: FormData): Promise<ActionResult> {
  const me = await requireMe();
  if (!isAdmin(me)) return { error: 'Admins only.' };
  const ads = PROVISIONAL_HOLIDAYS.map((h) => h.ad);
  const ens = PROVISIONAL_HOLIDAYS.map((h) => h.name_en);
  const nes = PROVISIONAL_HOLIDAYS.map((h) => h.name_ne);
  const scopes = PROVISIONAL_HOLIDAYS.map((h) => h.scope);
  try {
    const rows = await db(me, (d) => d.query<{ id: string }>(
      `insert into government_holidays (holiday_ad, name_en, name_ne, scope, decision, gazette_ref)
       select ad, en, ne, sc::public.holiday_scope, 'observe'::public.holiday_decision, $5
         from unnest($1::date[], $2::text[], $3::text[], $4::text[]) as t(ad, en, ne, sc)
       on conflict (holiday_ad, name_en, group_name) do nothing
       returning id`,
      [ads, ens, nes, scopes, PROVISIONAL_GAZETTE_REF]));
    revalidatePath('/bs-calendar');
    revalidatePath('/calendar');
    const added = rows.length;
    return { ok: added === 0 ? 'Already up to date — nothing new to add.' : `Loaded ${added} provisional holiday${added === 1 ? '' : 's'}. They show on the calendar but don’t count as days off until you approve each fiscal year’s policy.` };
  } catch (e) { return { error: friendlyError(e) }; }
}
