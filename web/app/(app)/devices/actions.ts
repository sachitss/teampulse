'use server';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireMe, db, isAdmin } from '@/lib/me';
import { friendlyError } from '@/lib/db';
import { hashToken } from '@/lib/agent';
import type { ActionResult } from '@/components/action-form';

async function admin() {
  const me = await requireMe();
  if (!isAdmin(me)) throw Object.assign(new Error('Only an admin can manage devices.'), { code: '42501' });
  return me;
}

// A short, human-typable code: 12 chars from an unambiguous alphabet, grouped XXXX-XXXX-XXXX.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode(): string {
  const bytes = randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

/** Generate a one-time enrollment code bound to one employee. Shown once. */
export async function enrollCodeAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const p = z.object({ user_id: z.string().uuid() }).safeParse({ user_id: f.get('user_id') });
  if (!p.success) return { error: 'Choose an employee to enroll a device for.' };
  const code = newCode();
  try {
    const me = await admin();
    await db(me, (d) => d.query(
      `insert into enrollment_codes (code_hash, user_id, expires_at, created_by)
       values ($1, $2, now() + interval '24 hours', auth.uid())`,
      [hashToken(code), p.data.user_id]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/devices');
  return { ok: 'Enrollment code created (valid 24 hours, one use). Enter it in the agent installer on that person’s computer:', link: code };
}

export async function revokeDeviceAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const p = z.object({ device_id: z.string().uuid() }).safeParse({ device_id: f.get('device_id') });
  if (!p.success) return { error: 'Bad device.' };
  try {
    const me = await admin();
    await db(me, (d) => d.query(`update devices set revoked_at = now() where id = $1`, [p.data.device_id]));
  } catch (e) { return { error: friendlyError(e) }; }
  revalidatePath('/devices');
  return { ok: 'Device revoked. It stops collecting and wipes its local queue at its next check-in.' };
}
