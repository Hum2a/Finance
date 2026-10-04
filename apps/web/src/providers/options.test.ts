import { describe, expect, it } from 'vitest';
import type { Provider } from '@finance/shared';
import {
  bankForName,
  existingProviderForName,
  providerOptionForKey,
  providerOptions,
} from './options';
import logos from './bank-logos.json';
import { BANKS } from './banks';
import { existsSync, readFileSync } from 'node:fs';

function provider(id: string, name: string, archivedAt: string | null = null): Provider {
  return { id, userId: 'owner', name, colour: '#123456', notes: null, archivedAt };
}

describe('bank catalogue and saved providers', () => {
  it('recognises aliases without guessing partial or unknown names', () => {
    expect(bankForName(' NS & I ')?.id).toBe('nsandi');
    expect(bankForName('RBS')?.id).toBe('rbs');
    expect(bankForName('Trading212')?.id).toBe('trading-212');
    expect(bankForName('Nationwide Building Society')?.id).toBe('nationwide');
    expect(bankForName('Pay Pal')?.id).toBe('paypal');
    expect(bankForName('PayPal UK')?.id).toBe('paypal');
    expect(bankForName('Revolut UK')?.id).toBe('revolut');
    expect(bankForName('Nationwide extra')).toBeNull();
    expect(bankForName('')).toBeNull();
  });
  it('shows active saved providers first and removes duplicate catalogue banks', () => {
    const options = providerOptions([
      provider('n', 'Nationwide Building Society'),
      provider('c', 'Custom'),
      provider('a', 'Chase', '2026-01-01'),
    ]);
    expect(options.slice(0, 2).map((option) => option.name)).toEqual([
      'Custom',
      'Nationwide Building Society',
    ]);
    expect(options.some((option) => option.key === 'bank:nationwide')).toBe(false);
    expect(options.find((option) => option.key === 'provider:n')?.colour).toBe('#123456');
    expect(options.some((option) => option.key === 'bank:chase')).toBe(true);
    expect(options.some((option) => option.key === 'provider:a')).toBe(false);
  });
  it('reuses exact names or known aliases, never archived providers', () => {
    const providers = [
      provider('archived', 'Chase', '2026-01-01'),
      provider('saved', 'Chase UK'),
      provider('custom', 'My Provider'),
    ];
    expect(existingProviderForName(providers, 'Chase')?.id).toBe('saved');
    expect(existingProviderForName(providers, 'my provider')?.id).toBe('custom');
    expect(existingProviderForName(providers, 'My Provider Plus')).toBeNull();
    expect(existingProviderForName([providers[0]!], 'Chase')).toBeNull();
    const digitalProviders = [provider('wallet', 'Pay Pal'), provider('digital', 'Revolut UK')];
    expect(existingProviderForName(digitalProviders, 'PayPal')?.id).toBe('wallet');
    expect(existingProviderForName(digitalProviders, 'Revolut')?.id).toBe('digital');
    const digitalOptions = providerOptions(digitalProviders);
    expect(digitalOptions.some((option) => ['bank:paypal', 'bank:revolut'].includes(option.key))).toBe(false);
  });
  it('retains a catalogue selection when saved provider data changes', () => {
    const options = providerOptions([provider('saved', 'Chase UK')]);
    expect(providerOptionForKey(options, 'bank:chase')?.name).toBe('Chase');
    expect(providerOptionForKey(options, 'provider:saved')?.providerId).toBe('saved');
    expect(providerOptionForKey(options, 'custom')).toBeNull();
    expect(providerOptionForKey(options, 'bank:unknown')).toBeNull();
  });
  it('ships valid local logos with recorded official sources', () => {
    const sources = JSON.parse(
      readFileSync(new URL('../../public/banks/sources.json', import.meta.url), 'utf8')
    ) as { file: string; source: string; website: string }[];
    expect(new Set(BANKS.map((bank) => bank.id)).size).toBe(BANKS.length);
    for (const [id, path] of Object.entries(logos)) {
      expect(BANKS.some((bank) => bank.id === id)).toBe(true);
      expect(path).toMatch(/^\/banks\/[a-z0-9-]+\.(png|ico|svg)$/);
      expect(existsSync(new URL(`../../public${path}`, import.meta.url))).toBe(true);
      expect(sources.find((source) => `/banks/${source.file}` === path)?.source).toMatch(
        /^https:\/\//
      );
    }
  });
});
