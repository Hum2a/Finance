import { accountCategory } from './net-worth';
import type { AccountStatus, AccountType, IsaType } from './savings';

/**
 * FSCS deposit protection: per person, per UK-authorised institution (one
 * banking licence). Checked on fscs.org.uk on 2 October 2026.
 */
export const FSCS_SOURCE_URL = 'https://www.fscs.org.uk/what-we-cover/banks-building-societies-credit-unions/deposit-limit/';

/** The limit in force from each date. Add a row when it changes; never edit history. */
export const FSCS_DEPOSIT_LIMITS = [
  { effectiveFrom: '2017-01-30', limitPence: 8_500_000 },
  { effectiveFrom: '2025-12-01', limitPence: 12_000_000 },
] as const;

/** Over this share of the limit the institution shows amber; over 100% it shows red. */
export const FSCS_AMBER_BPS = 8_000;

export const FSCS_NOTES = [
  'Temporary high balances, such as house sale proceeds, are protected up to £1.4m for six months. They are not modelled here.',
  'Stocks & shares and innovative finance ISAs are investments, covered separately from deposits, so they are left out.',
  'Joint accounts are not modelled; each joint holder has their own limit.',
] as const;

/** The FCA register shows which brands share one authorisation. */
export const FCA_REGISTER_URL = 'https://register.fca.org.uk/s/';

export function fscsLimitOn(date: string): number {
  let limit: number = FSCS_DEPOSIT_LIMITS[0].limitPence;
  for (const row of FSCS_DEPOSIT_LIMITS) if (row.effectiveFrom <= date) limit = row.limitPence;
  return limit;
}

/** Cash held as a deposit. Investments are protected separately and do not count. */
/** Only cash counts: investments, pensions and liabilities are never deposits. */
export function isFscsDeposit(account: { type: AccountType; isaType: IsaType | null }): boolean {
  return accountCategory(account) === 'cash';
}

export type FscsState = 'ok' | 'amber' | 'red';

export type FscsGroup = {
  key: string;
  label: string;
  providers: { id: string; name: string }[];
  depositPence: number;
  limitPence: number;
  overPence: number;
  usedBps: number;
  state: FscsState;
};

export type FscsExposure = {
  limitPence: number;
  groups: FscsGroup[];
  excludedInvestmentPence: number;
};

/** Normalised licence group key. Blank means the provider has its own licence. */
export function licenceKey(provider: { id: string; licenceGroup: string | null }): string {
  const group = provider.licenceGroup?.trim().toLowerCase().replace(/\s+/g, ' ');
  return group ? `group:${group}` : `provider:${provider.id}`;
}

/**
 * Deposit balance per banking licence, the amount over the limit, and the
 * share of the limit used. Closed accounts and non-positive balances are left
 * out. Sorted by exposure, highest first.
 */
export function fscsExposure(
  accounts: readonly {
    providerId: string;
    type: AccountType;
    isaType: IsaType | null;
    status: AccountStatus;
    balancePence: number | null;
  }[],
  providers: readonly { id: string; name: string; licenceGroup: string | null }[],
  limitPence: number,
): FscsExposure {
  const providerById = new Map(providers.map((provider) => [provider.id, provider]));
  const groups = new Map<string, FscsGroup>();
  let excludedInvestmentPence = 0;
  for (const account of accounts) {
    if (account.status === 'closed' || account.balancePence == null || account.balancePence <= 0) continue;
    if (!isFscsDeposit(account)) {
      if (accountCategory(account) === 'investment') excludedInvestmentPence += account.balancePence;
      continue;
    }
    const provider = providerById.get(account.providerId);
    if (!provider) continue;
    const key = licenceKey(provider);
    const group = groups.get(key) ?? {
      key,
      label: provider.licenceGroup?.trim() || provider.name,
      providers: [],
      depositPence: 0,
      limitPence,
      overPence: 0,
      usedBps: 0,
      state: 'ok' as FscsState,
    };
    if (!group.providers.some((row) => row.id === provider.id)) group.providers.push({ id: provider.id, name: provider.name });
    group.depositPence += account.balancePence;
    groups.set(key, group);
  }
  const rows = [...groups.values()].map((group) => {
    const usedBps = limitPence <= 0 ? 0 : Math.floor((group.depositPence * 10_000) / limitPence);
    return {
      ...group,
      providers: group.providers.sort((left, right) => left.name.localeCompare(right.name)),
      overPence: Math.max(0, group.depositPence - limitPence),
      usedBps,
      // Compare exactly, not on the rounded share.
      state: (group.depositPence > limitPence
        ? 'red'
        : group.depositPence * 10_000 > limitPence * FSCS_AMBER_BPS
          ? 'amber'
          : 'ok') as FscsState,
    };
  });
  rows.sort((left, right) => right.depositPence - left.depositPence || left.label.localeCompare(right.label));
  return { limitPence, groups: rows, excludedInvestmentPence };
}

/** Provider ids whose banking licence group is over the limit. */
export function providersOverLimit(exposure: FscsExposure): Set<string> {
  return new Set(exposure.groups.filter((group) => group.state === 'red').flatMap((group) => group.providers.map((row) => row.id)));
}
