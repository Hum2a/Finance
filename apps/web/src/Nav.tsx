import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { LayoutDashboard, Wallet, ShieldCheck, ArrowLeftRight, CreditCard, Settings, Coins, Target, ReceiptText, BriefcaseBusiness, FileBarChart, CalendarDays } from 'lucide-react';
import { motion } from 'motion/react';

export const NAV_ITEMS = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    id: 'dashboard',
    icon: LayoutDashboard,
  },
  { to: '/', label: 'Accounts', id: 'accounts', icon: Wallet },
  { to: '/activity', label: 'Activity', id: 'activity', icon: ArrowLeftRight },
  { to: '/interest', label: 'Interest', id: 'interest', icon: Coins },
  { to: '/goals', label: 'Goals', id: 'goals', icon: Target },
  { to: '/spending', label: 'Spending', id: 'spending', icon: ReceiptText },
  { to: '/bills', label: 'Bills & subscriptions', id: 'bills', icon: CalendarDays },
  { to: '/income', label: 'Income & tax', id: 'income', icon: BriefcaseBusiness },
  { to: '/cards', label: 'Credit cards', id: 'cards', icon: CreditCard },
  { to: '/reports', label: 'Reports', id: 'reports', icon: FileBarChart },
  { to: '/audit', label: 'Audit & backups', id: 'audit', icon: ShieldCheck },
  { to: '/settings', label: 'Settings', id: 'settings', icon: Settings },
] as const;

export function AppNav() {
  const ref = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    // On a phone the tab bar scrolls; keep the current section in view.
    const nav = ref.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }, [pathname]);
  return (
    <nav ref={ref} className="app-nav" aria-label="Sections">
      {NAV_ITEMS.map(({ to, label, id, icon: Icon }) => (
        <NavLink key={id} to={to} end={id !== 'reports'} data-testid={`nav-${id}`}>
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="navigation-active"
                  className="nav-active"
                  transition={{ type: 'spring', stiffness: 350, damping: 32 }}
                />
              )}
              <Icon size={19} />
              <span>{label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}
