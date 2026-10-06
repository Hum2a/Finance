import { describe, expect, it } from 'vitest';
import { loginPath, signInDestination } from './navigation';

describe('returning to a workspace after sign-in', () => {
  it('preserves internal page, query and fragment and encodes the login link', () => {
    const destination = '/bills?bill=mine&since=2026-10-06#history';
    expect(signInDestination(destination)).toBe(destination);
    expect(
      new URL(
        loginPath(destination),
        'https://finance.invalid'
      ).searchParams.get('returnTo')
    ).toBe(destination);
    expect(loginPath('/')).toBe('/login');
  });
  it('rejects external redirects, control-character tricks and auth/API loops', () => {
    for (const value of [
      null,
      '',
      'https://evil.example',
      '//evil.example',
      '/\\evil.example',
      '/\n/evil.example',
      '/login?returnTo=/login',
      '/api/auth/sign-out',
      '/api/backup',
    ])
      expect(signInDestination(value)).toBe('/');
  });
});
