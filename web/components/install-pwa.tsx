'use client';
import { useEffect, useState } from 'react';

// Chrome/Edge/Android fire `beforeinstallprompt`; we stash it and trigger it from our own button.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/// A small, dismissible banner that lets the user add TeamPulse to their home screen.
/// - Android/desktop Chrome: shows an "Add to home screen" button wired to the real install prompt.
/// - iPhone Safari (no beforeinstallprompt): shows the Share → "Add to Home Screen" hint instead.
/// - Hidden entirely once installed/running standalone, or after the user dismisses it.
export function InstallPwa() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    // Already launched as an installed app → nothing to offer.
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || (navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return;
    if (sessionStorage.getItem('tp-install-dismissed') === '1') return;

    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e as BeforeInstallPromptEvent); setHidden(false); };
    const onInstalled = () => { setDeferred(null); setHidden(true); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);

    // iOS Safari never fires beforeinstallprompt — offer manual instructions there.
    const ua = navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua);
    const isSafari = isIos && /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    if (isSafari) { setIosHint(true); setHidden(false); }

    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (hidden) return null;

  const close = () => { setHidden(true); try { sessionStorage.setItem('tp-install-dismissed', '1'); } catch { /* private mode */ } };

  const install = async () => {
    if (!deferred) return;
    try { await deferred.prompt(); await deferred.userChoice; } catch { /* user cancelled */ }
    setDeferred(null);
    close();
  };

  return (
    <div className="notice" style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <span className="small">
        📲 Install TeamPulse as an app — it opens in its own window, no browser bar{deferred ? '.' : '. On iPhone: tap Share, then “Add to Home Screen”.'}
      </span>
      <span className="row">
        {deferred && <button type="button" className="btn small" onClick={install} data-testid="install-pwa">Install app</button>}
        <button type="button" className="btn small secondary" onClick={close}>Not now</button>
      </span>
    </div>
  );
}
