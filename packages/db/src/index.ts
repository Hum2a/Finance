import { Pool, neon } from '@neondatabase/serverless';
import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { drizzle as drizzlePool } from 'drizzle-orm/neon-serverless';
import { schema } from './schema/index';

/** Per-request factory. Call with c.env.DATABASE_URL inside a Worker handler. */
export function createDb(connectionString: string) {
  const sql = neon(connectionString);
  return drizzleHttp(sql, { schema });
}

/**
 * Transaction-capable client for Better Auth. Create it inside the request
 * and call `end()` when the response is finished.
 */
export function createAuthDb(connectionString: string) {
  const pool = new Pool({ connectionString });
  const db = drizzlePool(pool, { schema });
  return { db, end: () => pool.end() };
}

export type FinanceDb = ReturnType<typeof createDb>;
export type FinanceAuthDb = ReturnType<typeof createAuthDb>['db'];

export { latestBalancesForUser, upsertBalanceSnapshot } from './balances';
export type { BalanceSnapshotWrite } from './balances';
export {
  account,
  passkey,
  accountSourceEnum,
  auditEvents,
  accountStatusEnum,
  accountTypeEnum,
  accounts,
  authSchema,
  balanceSnapshots,
  contributions,
  isaTypeEnum,
  providers,
  rateHistory,
  schema,
  session,
  user,
  verification,
} from './schema/index';
export { AUTH_SCHEMA_SQL } from './schema/sql';
export { creditCards, creditEntries, creditStatements } from './schema/credit';
export { notificationLog, userSettings } from './schema/notifications';
export { referenceRates } from './schema/reference';
export { forecastSettings, goalAccounts, goals } from './schema/planning';
export { budgets, categories, categoryRules, importPresets, imports, transactions } from './schema/spending';

export { clients, invoices, businessExpenses, taxPayments } from './schema/income';
