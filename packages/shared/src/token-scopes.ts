/**
 * Pure helpers for finer token scopes: account allowlists, no-DOB settings reads,
 * and per-agent permission presets (PRJ-2085).
 */
import { emptyPermissions, type ApiPermissions, type ApiResource, type ResourcePermission } from './api-tokens';

export interface FineTokenScope {
  readonly accountAllowlist?: readonly string[] | null | undefined;
  readonly allowDobRead?: boolean | undefined;
  readonly permissions: ApiPermissions;
}

/**
 * Returns true if the token is permitted to access `accountId`.
 * Null/undefined allowlist means unrestricted (all accounts belonging to the user).
 * An empty array `[]` fails closed (no accounts permitted).
 */
export function isAccountAllowedByScope(scope: FineTokenScope, accountId: string): boolean {
  if (scope.accountAllowlist === undefined || scope.accountAllowlist === null) return true;
  return scope.accountAllowlist.includes(accountId);
}

/**
 * Strip date of birth and sensitive identity fields from settings objects unless explicitly allowed.
 */
export function redactSettingsForScope<T extends Record<string, unknown>>(
  settings: T,
  scope: FineTokenScope,
): Omit<T, 'dateOfBirth' | 'dob' | 'niNumber'> & Partial<Pick<T, never>> {
  if (scope.allowDobRead) {
    return settings;
  }
  const clone: Record<string, unknown> = { ...settings };
  delete clone.dateOfBirth;
  delete clone.dob;
  delete clone.niNumber;
  return clone as Omit<T, 'dateOfBirth' | 'dob' | 'niNumber'>;
}

export type AgentPresetId = 'reader' | 'bill_watcher' | 'importer' | 'tax_prep' | 'assistant_safe';

function grant(
  base: Record<ApiResource, ResourcePermission>,
  resource: ApiResource,
  perm: Partial<ResourcePermission>,
): void {
  const admin = Boolean(perm.admin);
  const write = Boolean(perm.write) || admin;
  const read = Boolean(perm.read) || write;
  base[resource] = { read, write, admin };
}

/** Built-in least-privilege permission presets for common AI agents. */
export function agentTokenPreset(preset: AgentPresetId): FineTokenScope {
  const perms = emptyPermissions();
  switch (preset) {
    case 'reader':
      grant(perms, 'overview', { read: true });
      grant(perms, 'accounts', { read: true });
      grant(perms, 'bills', { read: true });
      grant(perms, 'credit', { read: true });
      grant(perms, 'spending', { read: true });
      grant(perms, 'planning', { read: true });
      grant(perms, 'reference', { read: true });
      return { permissions: perms, allowDobRead: false, accountAllowlist: null };
    case 'bill_watcher':
      grant(perms, 'overview', { read: true });
      grant(perms, 'bills', { read: true, write: true });
      grant(perms, 'accounts', { read: true });
      return { permissions: perms, allowDobRead: false, accountAllowlist: null };
    case 'importer':
      grant(perms, 'accounts', { read: true, write: true });
      grant(perms, 'spending', { read: true, write: true });
      grant(perms, 'bills', { read: true });
      return { permissions: perms, allowDobRead: false, accountAllowlist: null };
    case 'tax_prep':
      grant(perms, 'overview', { read: true });
      grant(perms, 'income', { read: true });
      grant(perms, 'reports', { read: true });
      grant(perms, 'reference', { read: true });
      grant(perms, 'settings', { read: true });
      return { permissions: perms, allowDobRead: false, accountAllowlist: null };
    case 'assistant_safe':
      grant(perms, 'overview', { read: true });
      grant(perms, 'accounts', { read: true });
      grant(perms, 'bills', { read: true });
      grant(perms, 'credit', { read: true });
      grant(perms, 'planning', { read: true });
      grant(perms, 'reference', { read: true });
      grant(perms, 'settings', { read: true });
      return { permissions: perms, allowDobRead: false, accountAllowlist: null };
  }
}
