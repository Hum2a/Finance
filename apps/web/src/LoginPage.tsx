import { LOGIN_MESSAGE, RATE_LIMIT_MESSAGE } from '@finance/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { signInDestination } from './auth/navigation';
import { pennyChallengeSessionSchema } from '@finance/shared';
import {
  Leaf,
  LockKeyhole,
  ArrowRight,
  KeyRound,
  RefreshCw,
} from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { AnimatedButton } from './components/animate-ui/button';
import {
  CodeSlots,
  type CodeSlotsStatus,
} from './components/react-bits/code-slots';
import { Button } from './components/ui/button';
import { signInWithPasskey, supportsPasskeys } from './auth/passkeys';
import { useReducedMotion } from './hooks/use-reduced-motion';

type Step = 'email' | 'code';

export function LoginPage() {
  const reduced = useReducedMotion();
  const navigate = useNavigate();
  const location = useLocation(),
    queries = useQueryClient();
  const destination = signInDestination(
    new URLSearchParams(location.search).get('returnTo')
  );
  const signedOut = !!(
    location.state &&
    typeof location.state === 'object' &&
    'signedOut' in location.state &&
    location.state.signedOut === true
  );
  const [checking, setChecking] = useState(!signedOut),
    [checkError, setCheckError] = useState(false),
    [checkAttempt, setCheckAttempt] = useState(0);
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeStatus, setCodeStatus] = useState<CodeSlotsStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resending, setResending] = useState(false);
  const [passkeysAvailable] = useState(supportsPasskeys);

  useEffect(() => {
    if (signedOut) return;
    let cancelled = false;
    setChecking(true);
    setCheckError(false);
    void fetch('/api/me', { credentials: 'include' })
      .then(async (response) => {
        if (response.ok) {
          pennyChallengeSessionSchema.parse(await response.json());
          if (!cancelled) navigate(destination, { replace: true });
        } else if (!cancelled && response.status !== 401) setCheckError(true);
      })
      .catch(() => {
        if (!cancelled) setCheckError(true);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [signedOut, destination, navigate, checkAttempt]);

  function finishSignIn() {
    queries.clear();
    navigate(destination, { replace: true });
  }

  async function sendLoginEmail(): Promise<boolean> {
    const response = await fetch('/api/auth/login/request', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const body = (await response.json()) as { message?: string };
    if (response.status === 429) {
      setMessage(body.message ?? RATE_LIMIT_MESSAGE);
      return false;
    }
    if (!response.ok) {
      setMessage(body.message ?? 'Enter a valid email address.');
      return false;
    }
    setMessage(body.message ?? LOGIN_MESSAGE);
    return true;
  }

  async function requestCode(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      if (await sendLoginEmail()) setStep('code');
    } catch {
      setMessage('Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function resendCode() {
    setPending(true);
    setResending(true);
    setMessage(null);
    try {
      if (await sendLoginEmail()) {
        setCode('');
        setCodeStatus('idle');
      }
    } catch {
      setMessage('Something went wrong. Try again.');
    } finally {
      setResending(false);
      setPending(false);
    }
  }

  async function passkeySignIn() {
    setPending(true);
    setMessage(null);
    try {
      await signInWithPasskey();
      finishSignIn();
    } catch (error) {
      // A cancelled prompt is not an error worth alarming about.
      setMessage(
        error instanceof Error && error.name === 'NotAllowedError'
          ? 'Passkey sign-in was cancelled.'
          : error instanceof Error
          ? error.message
          : 'Passkey sign-in did not work. Use an email code instead.'
      );
    } finally {
      setPending(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    if (code.length !== 6) {
      setMessage('Enter the 6-digit code.');
      setCodeStatus('error');
      return;
    }
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/sign-in/email-otp', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp: code }),
      });
      if (!response.ok) {
        setMessage('That code is invalid or expired.');
        setCodeStatus('error');
        return;
      }
      finishSignIn();
    } catch {
      setMessage('Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <MotionConfig
      reducedMotion={reduced ? 'always' : 'user'}
      transition={{ duration: reduced ? 0 : 0.2 }}
    >
      <main className="login-page">
        <section className="login-story">
          <div className="brand">
            <span className="brand-icon">
              <Leaf size={23} />
            </span>
            Finance
          </div>
          <div>
            <p className="eyebrow">A LITTLE MORE CLARITY</p>
            <h1>
              Good things
              <br /> take a little
              <br /> <em>growing.</em>
            </h1>
            <p>
              All your savings. One thoughtful space.
              <br />A clearer picture of what comes next.
            </p>
          </div>
          <span className="login-story-footer">
            Made for your everyday peace of mind.
          </span>
          <div className="login-orbit orbit-one" aria-hidden="true" />
          <div className="login-orbit orbit-two" aria-hidden="true" />
        </section>
        <motion.section
          className="login"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
        >
          <span className="login-lock">
            <LockKeyhole size={24} />
          </span>
          <p className="eyebrow">YOUR PERSONAL WORKSPACE</p>
          <h1>
            Welcome back<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">
            {step === 'email'
              ? 'A fresh perspective on your savings is a sign-in away.'
              : 'Enter your code to pick up where you left off.'}
          </p>
          {checking && <p role="status">Checking your saved sign-in…</p>}
          {checkError && (
            <div>
              <p role="alert">
                Could not check your saved sign-in. Try again, or use a sign-in
                method below.
              </p>
              <AnimatedButton
                variant="outline"
                onClick={() => setCheckAttempt((n) => n + 1)}
              >
                Try saved sign-in again
              </AnimatedButton>
            </div>
          )}
          {step === 'email' ? (
            <form onSubmit={requestCode}>
              <label htmlFor="email">Email</label>
              <input
                id="email"
                data-testid="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
              <AnimatedButton
                type="submit"
                data-testid="login-submit"
                disabled={pending || checking}
              >
                {pending ? 'Sending…' : 'Email me a code'}
                <ArrowRight size={16} />
              </AnimatedButton>
              {passkeysAvailable ? (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="login-passkey"
                  disabled={pending || checking}
                  onClick={() => void passkeySignIn()}
                >
                  <KeyRound size={16} /> Sign in with passkey
                </Button>
              ) : null}
            </form>
          ) : (
            <form onSubmit={submitCode}>
              <p data-testid="login-check-email">
                Check your email for a link.
              </p>
              <label htmlFor="code">Code</label>
              <CodeSlots
                id="code"
                testId="login-code"
                value={code}
                status={codeStatus}
                disabled={pending && !resending}
                autoFocus
                slotSize={40}
                gap={6}
                onChange={(next) => {
                  setCode(next);
                  setCodeStatus((current) =>
                    current === 'error' ? 'idle' : current
                  );
                }}
              />
              <AnimatedButton
                type="submit"
                data-testid="login-code-submit"
                disabled={pending}
              >
                {pending && !resending ? 'Signing in…' : 'Sign in'}
                <ArrowRight size={16} />
              </AnimatedButton>
              <p className="login-resend">
                Didn't get it?
                <Button
                  type="button"
                  variant="link"
                  data-testid="login-resend"
                  disabled={pending}
                  onClick={() => void resendCode()}
                >
                  <RefreshCw
                    size={14}
                    className={resending && !reduced ? 'refreshing' : undefined}
                  />
                  {resending ? 'Sending…' : 'Resend email'}
                </Button>
              </p>
            </form>
          )}
          {message ? (
            <p role="status" data-testid="login-message">
              {message}
            </p>
          ) : null}
          <p className="login-security">
            <LockKeyhole size={13} />
            Stay signed in on this browser for up to 90 days. Add a passkey in
            Settings for quick sign-in when needed.
          </p>
        </motion.section>
      </main>
    </MotionConfig>
  );
}
