import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { AppShell } from './AppShell';

export function RequireAuth({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'no'>('loading');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/me', { credentials: 'include' })
      .then((response) => {
        if (!cancelled) setStatus(response.ok ? 'ok' : 'no');
      })
      .catch(() => {
        if (!cancelled) setStatus('no');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (status === 'loading')
    return (
      <main className="login">
        <p>Loading</p>
      </main>
    );
  if (status === 'no') return <Navigate to="/login" replace />;
  return <AppShell>{children}</AppShell>;
}
