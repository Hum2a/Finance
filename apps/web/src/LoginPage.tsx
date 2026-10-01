import { LOGIN_MESSAGE, RATE_LIMIT_MESSAGE } from '@finance/shared';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';

type Step = 'email' | 'code';

export function LoginPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function requestCode(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch('/api/auth/login/request', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const body = (await response.json()) as { message?: string };
      if (response.status === 429) {
        setMessage(body.message ?? RATE_LIMIT_MESSAGE);
        return;
      }
      if (!response.ok) {
        setMessage(body.message ?? 'Enter a valid email address.');
        return;
      }
      setMessage(body.message ?? LOGIN_MESSAGE);
      setStep('code');
    } catch {
      setMessage('Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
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
        return;
      }
      navigate('/', { replace: true });
    } catch {
      setMessage('Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login">
      <h1>Finance</h1>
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
          <button type="submit" data-testid="login-submit" disabled={pending}>
            Email me a code
          </button>
        </form>
      ) : (
        <form onSubmit={submitCode}>
          <p data-testid="login-check-email">Check your email for a link.</p>
          <label htmlFor="code">Code</label>
          <input
            id="code"
            data-testid="login-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
          />
          <button type="submit" data-testid="login-code-submit" disabled={pending}>
            Sign in
          </button>
        </form>
      )}
      {message ? <p data-testid="login-message">{message}</p> : null}
    </main>
  );
}
