import { describe, expect, it } from 'vitest';
import { cacheName, isCacheable, parsePushPayload, staleCaches, swStrategy } from './routes';

const origin = 'https://finance.humza.website';
const get = (path: string, mode = 'cors') => ({ url: `${origin}${path}`, method: 'GET', mode });

describe('swStrategy', () => {
  it('never caches the API, whatever the method or mode', () => {
    expect(swStrategy(get('/api/accounts/overview'), origin)).toBe('network-only');
    expect(swStrategy(get('/api/export/transactions.csv', 'navigate'), origin)).toBe('network-only');
    expect(swStrategy({ ...get('/api/balances/bulk'), method: 'POST' }, origin)).toBe('network-only');
    expect(swStrategy(get('/api'), origin)).toBe('network-only');
  });

  it('keeps pages network-first and hashed assets cache-first', () => {
    expect(swStrategy(get('/', 'navigate'), origin)).toBe('network-first');
    expect(swStrategy(get('/dashboard', 'navigate'), origin)).toBe('network-first');
    expect(swStrategy(get('/assets/index-abc123.js'), origin)).toBe('cache-first');
    expect(swStrategy(get('/manifest.webmanifest'), origin)).toBe('cache-first');
  });

  it('leaves the worker itself, unknown paths, and other origins to the network', () => {
    expect(swStrategy(get('/sw.js'), origin)).toBe('network-only');
    expect(swStrategy(get('/robots.txt'), origin)).toBe('network-only');
    expect(swStrategy({ url: 'https://cdn.example.com/assets/x.js', method: 'GET' }, origin)).toBe('network-only');
    expect(swStrategy({ url: 'not a url', method: 'GET' }, origin)).toBe('network-only');
  });
});

describe('caching rules', () => {
  const headers = (value: string | null) => ({ get: () => value });

  it('stores only complete same-origin responses without no-store', () => {
    expect(isCacheable({ ok: true, type: 'basic', headers: headers('public, max-age=31536000') })).toBe(true);
    expect(isCacheable({ ok: true, type: 'basic', headers: headers('no-store') })).toBe(false);
    expect(isCacheable({ ok: false, type: 'basic', headers: headers(null) })).toBe(false);
    expect(isCacheable({ ok: true, type: 'opaque', headers: headers(null) })).toBe(false);
  });

  it('deletes caches from older deploys only', () => {
    expect(staleCaches(['finance-shell-old', cacheName('new'), 'other-app'], 'new')).toEqual(['finance-shell-old']);
  });
});

describe('parsePushPayload', () => {
  it('renders a well-formed payload', () => {
    expect(parsePushPayload({ title: 'Finance', body: '2 items', path: '/bills' })).toEqual({
      title: 'Finance',
      body: '2 items',
      path: '/bills',
    });
  });

  it('falls back safely for malformed or off-site payloads', () => {
    expect(parsePushPayload(null).path).toBe('/dashboard');
    expect(parsePushPayload('nope').title).toBe('Finance');
    expect(parsePushPayload({ title: 'x', body: 'y', path: '//evil.example' }).path).toBe('/dashboard');
    expect(parsePushPayload({ title: 'x', body: 'y', path: 'https://evil.example' }).path).toBe('/dashboard');
    expect(parsePushPayload({ title: 'x', body: 'y', path: '/api/accounts' }).path).toBe('/dashboard');
  });
});
