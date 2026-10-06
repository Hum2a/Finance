import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { loginPath } from './auth/navigation';
import { AppShell } from './AppShell';
import { AnimatedButton } from './components/animate-ui/button';
import {
  londonDate,
  pennyChallengeCatchUpResponseSchema,
  pennyChallengeSessionSchema,
} from '@finance/shared';
import { useQueryClient } from '@tanstack/react-query';

export function RequireAuth({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'no' | 'error'>(
    'loading'
  );
  const [attempt, setAttempt] = useState(0);
  const checkedDay = useRef<string | null>(null);
  const queries = useQueryClient();
  const location = useLocation();

  useEffect(() => {
    if (checkedDay.current === londonDate()) {
      setStatus('ok');
      return;
    }
    let cancelled = false;
    fetch('/api/me', { credentials: 'include' })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          if (response.status === 401) queries.clear();
          setStatus(response.status === 401 ? 'no' : 'error');
          return;
        }
        const session = pennyChallengeSessionSchema.parse(
          await response.json()
        );
        if (cancelled) return;
        if (!session.hasDailySavers) {
          checkedDay.current = londonDate();
          if (!cancelled) setStatus('ok');
          return;
        }
        // Complete catch-up before any screen reads its balances. The server cursor makes retries safe.
        const caughtUp = await fetch('/api/penny-challenges/catch-up', {
          method: 'POST',
          credentials: 'include',
        });
        if (cancelled) return;
        if (caughtUp.ok) {
          const result = pennyChallengeCatchUpResponseSchema.parse(
            await caughtUp.json()
          );
          if (cancelled) return;
          checkedDay.current = result.checkedOn;
          if (!cancelled) {
            queries.removeQueries();
            setStatus('ok');
          }
        } else if (!cancelled) {
          if (caughtUp.status === 401) queries.clear();
          setStatus(caughtUp.status === 401 ? 'no' : 'error');
        }
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, queries]);

  useEffect(() => {
    const revisit = () => {
      if (
        document.visibilityState === 'visible' &&
        checkedDay.current &&
        checkedDay.current !== londonDate()
      ) {
        checkedDay.current = null;
        setStatus('loading');
        setAttempt((value) => value + 1);
      }
    };
    window.addEventListener('focus', revisit);
    document.addEventListener('visibilitychange', revisit);
    return () => {
      window.removeEventListener('focus', revisit);
      document.removeEventListener('visibilitychange', revisit);
    };
  }, []);

  if (status === 'loading')
    return (
      <main className="login">
        <p role="status">Opening your workspace and checking daily savers…</p>
      </main>
    );
  if (status === 'no')
    return (
      <Navigate
        to={loginPath(`${location.pathname}${location.search}${location.hash}`)}
        replace
      />
    );
  if (status === 'error')
    return (
      <main className="login">
        <p role="alert">
          Could not open your workspace or check daily savers. Your recorded
          data is safe.
        </p>
        <AnimatedButton
          onClick={() => {
            setStatus('loading');
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </AnimatedButton>
      </main>
    );
  return <AppShell>{children}</AppShell>;
}
