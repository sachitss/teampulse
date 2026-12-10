import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { asSystem } from '@/lib/db';
import { beginRegistration } from '@/lib/webauthn';

// Start adding a passkey to the signed-in account.
export async function POST() {
  const sess = await getSession();
  if (!sess) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  const { options, challengeId } = await asSystem((db) => beginRegistration(db, sess.userId, sess.email));
  return NextResponse.json({ options, challengeId });
}
