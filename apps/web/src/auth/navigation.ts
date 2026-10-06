const base = 'https://finance.invalid';

/** Only return to a same-origin app page; never an auth/API endpoint or another site. */
export function signInDestination(value: string | null | undefined): string {
  if (!value?.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return '/';
  try {
    const url = new URL(value, base);
    if (url.origin !== base || /^\/(?:login|api)(?:\/|$)/.test(url.pathname))
      return '/';
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/';
  }
}

export function loginPath(value: string): string {
  const destination = signInDestination(value);
  return destination === '/'
    ? '/login'
    : `/login?${new URLSearchParams({ returnTo: destination })}`;
}
