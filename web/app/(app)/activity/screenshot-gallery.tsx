'use client';
import { useState, useEffect, useCallback } from 'react';

// Screenshot grid with an in-page lightbox.
//
// Why a lightbox instead of a plain link: the thumbnails used to be
// `<a target="_blank">`, which opens the image in a new WebView context on the
// mobile (Capacitor/Android) app. That context has no history, so the Android
// back button exits the whole app instead of returning to the activity list.
//
// Here, opening a shot pushes a history entry. Capacitor's default back button
// does webView.goBack() when history exists, so the hardware back button (and
// the browser back button, and Escape, and the ✕) all just close the viewer and
// leave the app on the activity page.
export function ScreenshotGallery({ shots }: { shots: { id: string; time: string }[] }) {
  const [active, setActive] = useState<string | null>(null);

  const open = useCallback((id: string) => {
    setActive(id);
    // Keep any state Next's router stored; add our marker. URL is unchanged.
    history.pushState({ ...history.state, shotOpen: true }, '');
  }, []);

  // The ✕ / backdrop path: step back in history, which fires popstate below.
  const close = useCallback(() => { history.back(); }, []);

  // A back navigation (hardware back, browser back, or our close()) lands here.
  useEffect(() => {
    const onPop = () => setActive(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active, close]);

  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
      {shots.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => open(s.id)}
          style={{ display: 'block', width: 200, padding: 0, border: 'none', background: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
        >
          <img
            src={`/activity/shot/${s.id}`}
            alt=""
            loading="lazy"
            style={{ width: 200, height: 125, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border, #ddd)', display: 'block' }}
          />
          <span className="small muted">{s.time}</span>
        </button>
      ))}

      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Screenshot"
          onClick={close}
          style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgb(0 0 0 / 0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <button
            type="button"
            aria-label="Close"
            onClick={close}
            style={{ position: 'fixed', top: 10, right: 14, fontSize: '1.7rem', lineHeight: 1, color: '#fff', background: 'none', border: 'none', cursor: 'pointer', zIndex: 61 }}
          >
            ✕
          </button>
          <img
            src={`/activity/shot/${active}`}
            alt="Screenshot"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 8 }}
          />
        </div>
      )}
    </div>
  );
}
