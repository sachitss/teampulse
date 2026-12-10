'use server';
import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/auth';
import { asSystem } from '@/lib/db';
import { deletePasskey } from '@/lib/webauthn';
import type { ActionResult } from '@/components/action-form';

export async function deletePasskeyAction(_: ActionResult, f: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const id = String(f.get('id') ?? '');
  if (!id) return { error: 'Missing id.' };
  await asSystem((db) => deletePasskey(db, s.userId, id));
  revalidatePath('/account');
  return { ok: 'Removed.' };
}
