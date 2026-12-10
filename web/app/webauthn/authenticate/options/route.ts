import { NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { beginAuthentication } from '@/lib/webauthn';

// Start a biometric sign-in (discoverable passkey — the device offers the right account).
export async function POST() {
  const { options, challengeId } = await asSystem((db) => beginAuthentication(db));
  return NextResponse.json({ options, challengeId });
}
