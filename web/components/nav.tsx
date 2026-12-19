'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect } from 'react';

export interface NavItem { href: string; label: string; icon: string }

export function TopNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Main">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? 'page' : undefined}>{i.label}</Link>
      ))}
    </nav>
  );
}

// Hamburger menu shown on phones (the top nav is hidden there). It lists EVERY
// section, so admin/HR-only items that don't fit in the bottom tab bar
// (Activity, Devices, Projects, People, BS Calendar, Settings) stay reachable.
export function BurgerMenu({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  // Close whenever the route changes (e.g. after tapping an item).
  useEffect(() => { setOpen(false); }, [path]);

  // Close on Escape for keyboard users.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="burger"
        aria-label={open ? 'Close menu' : 'Open menu'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden>{open ? '✕' : '☰'}</span>
      </button>
      {open && <div className="menu-scrim" onClick={() => setOpen(false)} aria-hidden />}
      {open && (
        <nav className="menu-drawer" aria-label="All sections">
          {items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={path.startsWith(i.href) ? 'page' : undefined}
              onClick={() => setOpen(false)}
            >
              <span className="ico" aria-hidden>{i.icon}</span>{i.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

export function TabBar({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="tabbar" aria-label="Quick navigation">
      {items.slice(0, 5).map((i) => (
        <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? 'page' : undefined}>
          <span className="ico" aria-hidden>{i.icon}</span>{i.label}
        </Link>
      ))}
    </nav>
  );
}
