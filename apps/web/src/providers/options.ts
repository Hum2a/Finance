import type { Provider } from '@finance/shared';
import { BANKS, type Bank } from './banks';

export type ProviderOption = {
  key: string;
  name: string;
  colour: string;
  bank: Bank | null;
  providerId: string | null;
};

export function normaliseProviderName(name: string): string {
  return name
    .trim()
    .toLocaleLowerCase('en-GB')
    .replace(/[^a-z0-9]/g, '');
}

export function bankForName(name: string): Bank | null {
  const normalised = normaliseProviderName(name);
  if (!normalised) return null;
  return (
    BANKS.find((bank) =>
      [bank.name, ...bank.aliases].some((alias) => normaliseProviderName(alias) === normalised)
    ) ?? null
  );
}

export function providerOptions(providers: readonly Provider[]): ProviderOption[] {
  const existing = providers
    .filter((provider) => provider.archivedAt == null)
    .map((provider) => ({
      key: `provider:${provider.id}`,
      name: provider.name,
      colour: provider.colour,
      bank: bankForName(provider.name),
      providerId: provider.id,
    }));
  const represented = new Set(existing.flatMap((option) => (option.bank ? [option.bank.id] : [])));
  return [
    ...existing.sort((a, b) => a.name.localeCompare(b.name)),
    ...BANKS.filter((bank) => !represented.has(bank.id)).map((bank) => ({
      key: `bank:${bank.id}`,
      name: bank.name,
      colour: bank.colour,
      bank,
      providerId: null,
    })),
  ];
}

/** Reuse saved providers even when the user chose a catalogue bank before the query finished. */
export function existingProviderForName(
  providers: readonly Provider[],
  name: string
): Provider | null {
  const normalised = normaliseProviderName(name);
  if (!normalised) return null;
  const bank = bankForName(name);
  const active = providers.filter((provider) => provider.archivedAt == null);
  return (
    active.find((provider) => normaliseProviderName(provider.name) === normalised) ??
    (bank ? active.find((provider) => bankForName(provider.name)?.id === bank.id) : null) ??
    null
  );
}

export function providerOptionForKey(
  options: readonly ProviderOption[],
  key: string | null
): ProviderOption | null {
  const saved = options.find((option) => option.key === key);
  if (saved) return saved;
  const bank = BANKS.find((item) => key === `bank:${item.id}`);
  return bank
    ? { key: `bank:${bank.id}`, name: bank.name, colour: bank.colour, bank, providerId: null }
    : null;
}
