import { Link } from 'react-router-dom';

export function AppNav({ current }: { current: 'accounts' | 'dashboard' | 'audit' }) {
  return (
    <nav className="app-nav" aria-label="Sections">
      <Link to="/" aria-current={current === 'accounts' ? 'page' : undefined} data-testid="nav-accounts">
        Accounts
      </Link>
      <Link
        to="/dashboard"
        aria-current={current === 'dashboard' ? 'page' : undefined}
        data-testid="nav-dashboard"
      >
        Dashboard
      </Link>
      <Link to="/audit" aria-current={current === 'audit' ? 'page' : undefined} data-testid="nav-audit">
        Audit
      </Link>
    </nav>
  );
}
