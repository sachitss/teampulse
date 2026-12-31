import Link from 'next/link';
import { requireMe, isManagerOrAbove, isHr, isAdmin } from '@/lib/me';
import { TopNav, TabBar, BurgerMenu, type NavItem } from '@/components/nav';
import { InstallPwa } from '@/components/install-pwa';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireMe();
  const items: NavItem[] = [
    { href: '/today', label: 'Today', icon: '⏱' },
    { href: '/timesheet', label: 'Timesheet', icon: '🗓' },
    { href: '/leave', label: 'Leave', icon: '🌴' },
    { href: '/calendar', label: 'Calendar', icon: '📅' },
  ];
  if (isManagerOrAbove(me)) items.push({ href: '/approvals', label: 'Approvals', icon: '✔' });
  if (isManagerOrAbove(me)) items.push({ href: '/projects', label: 'Projects', icon: '📁' });
  if (isHr(me)) items.push({ href: '/people', label: 'People', icon: '👥' });
  // Pay and loans are personal: everyone sees their own; HR/admin see and manage everyone's.
  items.push({ href: '/pay', label: 'Pay', icon: '💰' });
  items.push({ href: '/loans', label: 'Loans', icon: '🏦' });
  if (isHr(me)) items.push({ href: '/payroll', label: 'Payroll', icon: '🧮' });
  if (isAdmin(me)) items.push({ href: '/activity', label: 'Activity', icon: '📸' });
  if (isAdmin(me)) items.push({ href: '/devices', label: 'Devices', icon: '💻' });
  if (isAdmin(me)) items.push({ href: '/bs-calendar', label: 'BS Calendar', icon: '🏛' });
  if (isAdmin(me)) items.push({ href: '/settings', label: 'Settings', icon: '⚙' });

  // Bottom tab bar (phones): the handful of sections reached most often. Admins
  // get Activity + Devices here so their monitoring tools are one tap from the
  // home screen; the full list stays in the burger menu for everyone.
  const tabItems: NavItem[] = [
    { href: '/today', label: 'Today', icon: '⏱' },
    { href: '/timesheet', label: 'Timesheet', icon: '🗓' },
    { href: '/leave', label: 'Leave', icon: '🌴' },
  ];
  if (isManagerOrAbove(me)) tabItems.push({ href: '/approvals', label: 'Approvals', icon: '✔' });
  if (isAdmin(me)) {
    tabItems.push({ href: '/activity', label: 'Activity', icon: '📸' });
    tabItems.push({ href: '/devices', label: 'Devices', icon: '💻' });
  } else {
    tabItems.push({ href: '/calendar', label: 'Calendar', icon: '📅' });
    tabItems.push({ href: '/pay', label: 'Pay', icon: '💰' });
  }

  return (
    <>
      <header className="topbar">
        <BurgerMenu items={items} />
        <Link href="/today" className="brand"><img src="/icons/icon-192.png" alt="" />TeamPulse</Link>
        <TopNav items={items} />
        <div className="who">
          <Link href="/account" className="name" title="Account &amp; biometric sign-in">{me.fullName}</Link>
          <Link href="/account" className="acct" title="Account &amp; biometric sign-in">Account</Link>
          <form action="/sign-out" method="post" style={{ display: 'inline' }}><button>Sign out</button></form>
        </div>
      </header>
      <main>
        <InstallPwa />
        {me.needsMfa && (
          <p className="notice warn">
            You signed in without two-factor, so your {me.role === 'admin' ? 'admin' : 'HR'} rights are switched off for this session.{' '}
            <Link href="/mfa" data-testid="go-mfa">Verify with your authenticator app</Link>
          </p>
        )}
        {children}
        <footer className="app-credit">Powered by Ing.-Büro Sachit Shrestha</footer>
      </main>
      <TabBar items={tabItems} />
    </>
  );
}
