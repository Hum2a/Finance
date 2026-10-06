import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Command, Leaf, LogOut, Moon, Search, Sun } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { AppNav, NAV_ITEMS } from './Nav';
import { Button } from './components/ui/button';
import { Dialog } from './components/ui/dialog';
import { useReducedMotion } from './hooks/use-reduced-motion';

export function AppShell({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('finance.theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      /* Storage is optional. */
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [commandOpen, setCommandOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // The installed app's status bar follows the chosen theme, not just the OS.
    const bar = theme === 'dark' ? '#101914' : '#f6f8f5';
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((meta) => meta.setAttribute('content', bar));
    try {
      localStorage.setItem('finance.theme', theme);
    } catch {
      /* Storage is optional. */
    }
  }, [theme]);
  useEffect(() => {
    function key(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const commands = [
    ...NAV_ITEMS.map((item) => ({
      label: item.label,
      run: () => navigate(item.to),
      icon: item.icon,
    })),
    {
      label: `Switch to ${theme === 'light' ? 'dark' : 'light'} theme`,
      run: () => setTheme((value) => (value === 'light' ? 'dark' : 'light')),
      icon: Moon,
    },
  ].filter((item) => item.label.toLowerCase().includes(search.toLowerCase()));
  async function signOut() {
    setSigningOut(true);
    setError(null);
    try {
      const result = await fetch('/api/auth/sign-out', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!result.ok) throw new Error('Could not sign out. Try again.');
      queryClient.clear();
      navigate('/login', { replace: true, state: { signedOut: true } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign out.');
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <MotionConfig
      reducedMotion={reduced ? 'always' : 'user'}
      transition={{ duration: reduced ? 0 : 0.2 }}
    >
      <div className="app-shell">
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <aside className="sidebar">
          <Link to="/dashboard" className="brand">
            <span className="brand-icon">
              <Leaf size={22} />
            </span>
            <span>
              Finance
              <span className="brand-caption">A little more clarity.</span>
            </span>
          </Link>
          <span className="nav-label">YOUR WORKSPACE</span>
          <AppNav />
          <div className="sidebar-note">
            <span className="note-icon">
              <Leaf size={20} />
            </span>
            <strong>Small steps. Bigger picture.</strong>
            <p>Keep your balances up to date and give your savings room to grow.</p>
            <Link to="/">
              Review accounts <ArrowUpRight size={14} />
            </Link>
          </div>
          <div className="sidebar-bottom">
            <span className="private-badge">
              <span /> Personal workspace
            </span>
            <Button variant="ghost" onClick={signOut} disabled={signingOut}>
              <LogOut />
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
          </div>
        </aside>
        <div className="workspace">
          <header className="workspace-bar">
            <span className="workspace-label">Your money, thoughtfully organised.</span>
            <div className="workspace-tools">
              <Button
                variant="outline"
                className="command-trigger"
                onClick={() => {
                  setSearch('');
                  setCommandOpen(true);
                }}
              >
                <Search />
                Quick jump <kbd>⌘ / Ctrl K</kbd>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
                data-testid="theme-toggle"
                onClick={() => setTheme((value) => (value === 'light' ? 'dark' : 'light'))}
              >
                {theme === 'light' ? <Moon /> : <Sun />}
              </Button>
              <span className="avatar" aria-label="Personal account">
                H
              </span>
            </div>
          </header>
          <main id="main-content" className="main-content">
            {children}
          </main>
        </div>
      </div>
      <Dialog
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        title="Quick jump"
        description="Find a page or change your appearance."
        testId="quick-jump"
      >
        <label className="search-field">
          <Search size={18} />
          <input
            autoFocus
            aria-label="Search commands"
            placeholder="Where would you like to go?"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="command-results">
          {commands.map((item) => (
            <Button
              key={item.label}
              variant="ghost"
              onClick={() => {
                item.run();
                setCommandOpen(false);
              }}
            >
              <item.icon size={18} />
              {item.label}
              <Command size={14} />
            </Button>
          ))}
          {commands.length === 0 && <p className="hint">No matching commands.</p>}
        </div>
      </Dialog>
    </MotionConfig>
  );
}
