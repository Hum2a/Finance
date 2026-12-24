/**
 * Mobile navigation model and PWA manifest shortcuts (PRJ-2126).
 */

export interface NavItemSpec {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly primaryMobile: boolean;
}

export const FINANCE_MOBILE_NAV: readonly NavItemSpec[] = [
  { id: 'today', label: 'Today', href: '/', primaryMobile: true },
  { id: 'accounts', label: 'Accounts', href: '/accounts', primaryMobile: true },
  { id: 'quick-update', label: 'Quick update', href: '/overview?action=quick-update', primaryMobile: true },
  { id: 'bills', label: 'Bills', href: '/bills', primaryMobile: true },
  { id: 'more', label: 'More', href: '/more', primaryMobile: true },
  { id: 'credit', label: 'Credit cards', href: '/credit', primaryMobile: false },
  { id: 'spending', label: 'Spending', href: '/spending', primaryMobile: false },
  { id: 'planning', label: 'Planning', href: '/planning', primaryMobile: false },
  { id: 'reports', label: 'Reports', href: '/reports', primaryMobile: false },
  { id: 'settings', label: 'Settings', href: '/settings', primaryMobile: false },
];

export interface PwaShortcutSpec {
  readonly name: string;
  readonly short_name: string;
  readonly url: string;
  readonly description: string;
}

export const FINANCE_PWA_SHORTCUTS: readonly PwaShortcutSpec[] = [
  {
    name: 'Quick update balances',
    short_name: 'Update',
    url: '/overview?action=quick-update',
    description: 'Log updated account balances in one step',
  },
  {
    name: 'View bills due',
    short_name: 'Bills',
    url: '/bills',
    description: 'Check upcoming bills and direct debits',
  },
  {
    name: 'Import CSV',
    short_name: 'Import',
    url: '/spending/imports',
    description: 'Upload a bank or Emma export',
  },
];
