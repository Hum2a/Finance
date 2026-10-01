import { NavLink } from 'react-router-dom';
import { LayoutDashboard, Wallet, ShieldCheck, ArrowLeftRight } from 'lucide-react';
import { motion } from 'motion/react';

export const NAV_ITEMS = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    id: 'dashboard',
    icon: LayoutDashboard,
  },
  { to: '/', label: 'Accounts', id: 'accounts', icon: Wallet },
  { to: '/activity', label: 'Payments', id: 'payments', icon: ArrowLeftRight },
  { to: '/audit', label: 'Activity & backups', id: 'audit', icon: ShieldCheck },
] as const;

export function AppNav() {
  return (
    <nav className="app-nav" aria-label="Sections">
      {NAV_ITEMS.map(({ to, label, id, icon: Icon }) => (
        <NavLink key={id} to={to} end data-testid={`nav-${id}`}>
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
