import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { asSystem } from '@/lib/db';
import { listPasskeys } from '@/lib/webauthn';
import { hasMfa } from '@/lib/signin-core';
import { fmtDateTime } from '@/lib/format';
import { ActionForm, Submit } from '@/components/action-form';
import { SetupPasskeyButton } from '@/components/passkey';
import { deletePasskeyAction } from './actions';

export const metadata = { title: 'Account' };

export default async function Account() {
  const s = await requireSession();
  const { passkeys, mfa } = await asSystem(async (db) => ({
    passkeys: await listPasskeys(db, s.userId),
    mfa: await hasMfa(db, s.userId),
  }));

  return (
    <>
      <h1>Your account</h1>

      <div className="card">
        <h2>Biometric sign-in</h2>
        <p className="muted small">
          Add this device’s fingerprint, Face ID or Windows Hello so you can sign in without typing your
          password or a code. The biometric never leaves your device — TeamPulse only stores a public key.
        </p>
        {passkeys.length > 0 && (
          <div style={{ margin: '10px 0' }}>
            {passkeys.map((p) => (
              <div key={p.id} className="spread" style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
                <div className="small">🔒 <strong>{p.label || 'Passkey'}</strong>
                  <div className="muted">Added {fmtDateTime(p.created_at)}{p.last_used_at ? ` · last used ${fmtDateTime(p.last_used_at)}` : ''}</div>
                </div>
                <ActionForm action={deletePasskeyAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <Submit className="btn small secondary">Remove</Submit>
                </ActionForm>
              </div>
            ))}
          </div>
        )}
        <SetupPasskeyButton />
        <p className="small muted" style={{ marginTop: 10 }}>Add it on each device you use — your phone, your PC.</p>
      </div>

      <div className="card">
        <h2>Two-factor (authenticator app)</h2>
        <p className="muted small">
          {mfa ? 'Set up — used as a second step when you sign in with your password. ' : 'Not set up. '}
          <Link href="/mfa">{mfa ? 'Re-verify' : 'Set up'}</Link>
        </p>
      </div>

      <div className="card">
        <h2>Password</h2>
        <p className="muted small"><Link href="/forgot-password">Change your password</Link> (sends a reset link to your email).</p>
      </div>
    </>
  );
}
