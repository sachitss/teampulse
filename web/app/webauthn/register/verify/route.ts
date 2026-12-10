import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { asSystem } from '@/lib/db';
import { finishRegistration } from '@/lib/webauthn';
import { SignInError } from '@/lib/signin-core';

// Finish adding a passkey: verify the attestation and store the public key.
export async function POST(req: Request) {
  const sess = await getSession();
  if (!sess) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  let body: { challengeId?: string; response?: unknown; label?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Bad request.' }, { status: 400 }); }
  if (!body?.challengeId || !body?.response) return NextResponse.json({ error: 'Bad request.' }, { status: 400 });
  try {
    await asSystem((db) => finishRegistration(db, sess.userId, body.challengeId!, body.response as never, body.label ?? null));
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof SignInError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error('passkey register verify', e);
    return NextResponse.json({ error: 'Could not set up this device.' }, { status: 500 });
  }
}
