'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { startRegistration, startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser';

function deviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return 'Android phone';
  if (/mac/i.test(ua)) return 'Mac';
  if (/windows/i.test(ua)) return 'Windows PC';
  return 'This device';
}

async function postJson(url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Account page: register this device's fingerprint / Face ID / Windows Hello as a passkey. */
export function SetupPasskeyButton() {
  const router = useRouter();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setSupported(browserSupportsWebAuthn()); }, []);

  const run = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const opt = await postJson('/webauthn/register/options');
      if (!opt.ok) throw new Error((opt.data.error as string) || 'Could not start.');
      const response = await startRegistration({ optionsJSON: opt.data.options as never });
      const ver = await postJson('/webauthn/register/verify', { challengeId: opt.data.challengeId, response, label: deviceLabel() });
      if (!ver.ok || !ver.data.ok) throw new Error((ver.data.error as string) || 'Could not finish.');
      setMsg('Added — you can now sign in on this device with your fingerprint or face.');
      router.refresh();
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name === 'NotAllowedError' || name === 'AbortError') setErr('Cancelled.');
      else setErr((e as Error)?.message || 'Could not set up biometric sign-in on this device.');
    } finally { setBusy(false); }
  };

  if (supported === false) return <p className="small muted">This browser doesn’t support biometric sign-in.</p>;
  return (
    <div>
      <button type="button" className="btn small" onClick={run} disabled={busy || supported === null} data-testid="setup-passkey">
        {busy ? 'Setting up…' : 'Add fingerprint / Face ID'}
      </button>
      {msg && <p className="notice ok small" style={{ marginTop: 8 }}>{msg}</p>}
      {err && <p className="notice bad small" style={{ marginTop: 8 }}>{err}</p>}
    </div>
  );
}

/** Sign-in page: sign in with a passkey (biometric), no password or code. */
export function PasskeySignInButton() {
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setSupported(browserSupportsWebAuthn()); }, []);

  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const opt = await postJson('/webauthn/authenticate/options');
      if (!opt.ok) throw new Error((opt.data.error as string) || 'Could not start.');
      const response = await startAuthentication({ optionsJSON: opt.data.options as never });
      const ver = await postJson('/webauthn/authenticate/verify', { challengeId: opt.data.challengeId, response });
      if (!ver.ok || !ver.data.ok) throw new Error((ver.data.error as string) || 'Sign-in failed.');
      window.location.href = '/today';
    } catch (e) {
      const name = (e as { name?: string })?.name;
      if (name !== 'NotAllowedError' && name !== 'AbortError') setErr((e as Error)?.message || 'Biometric sign-in failed.');
      setBusy(false);
    }
  };

  if (!supported) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="or-divider small muted" style={{ textAlign: 'center', margin: '8px 0' }}>or</div>
      <button type="button" className="btn secondary" style={{ width: '100%' }} onClick={run} disabled={busy} data-testid="passkey-signin">
        {busy ? 'Waiting for fingerprint / face…' : '🔒 Sign in with fingerprint / Face ID'}
      </button>
      {err && <p className="notice bad small" style={{ marginTop: 8 }}>{err}</p>}
    </div>
  );
}
