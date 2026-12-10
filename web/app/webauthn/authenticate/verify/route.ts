import { NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { startSession } from '@/lib/auth';
import { finishAuthentication } from '@/lib/webauthn';
import { SignInError } from '@/lib/signin-core';

// Finish a biometric sign-in: verify the assertion and open a full (aal2) session.
// A passkey proves device possession + user verification (the biometric), so it stands
// in for password + two-factor.
export async function POST(req: Request) {
  let body: { challengeId?: string; response?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Bad request.' }, { status: 400 }); }
  if (!body?.challengeId || !body?.response) return NextResponse.json({ error: 'Bad request.' }, { status: 400 });
  try {
    const userId = await asSystem((db) => finishAuthentication(db, body.challengeId!, body.response as never));
    await startSession(userId, 'aal2');
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof SignInError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error('passkey auth verify', e);
    return NextResponse.json({ error: 'Biometric sign-in failed.' }, { status: 500 });
  }
}
