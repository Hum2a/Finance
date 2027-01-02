import { Pool, neon } from '@neondatabase/serverless';
import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { drizzle as drizzlePool } from 'drizzle-orm/neon-serverless';
import { FINANCE_APP_ROLE, setRlsContext, type RlsContext } from './rls';
import { schema } from './schema/index';

/** Per-request factory. Call with c.env.DATABASE_URL inside a Worker handler. */
export function createDb(connectionString: string) {
  const sql = neon(connectionString);
  return drizzleHttp(sql, { schema });
}

/**
 * One pinned connection for the request. Row-level security settings survive
 * only on this connection, so every query in the request uses it.
 * Call `end()` when the response is finished.
 */
export async function createAuthDb(connectionString: string) {
  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  await client.query(`SET ROLE ${FINANCE_APP_ROLE}`);
  const db = drizzlePool(client, { schema });
  return {
    db,
    setContext: (ctx: RlsContext) => setRlsContext(db, ctx),
    end: async () => {
      client.release();
      await pool.end();
    },
  };
}

export type FinanceDb = ReturnType<typeof createDb>;
export type FinanceAuthDb = Awaited<ReturnType<typeof createAuthDb>>['db'];

export { latestBalancesForUser, upsertBalanceSnapshot } from './balances';
export { FINANCE_APP_ROLE, setRlsContext, setRlsUser } from './rls';
export type { RlsContext } from './rls';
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
export { creditBalanceSnapshots, creditCards, creditEntries, creditStatements } from './schema/credit';
export { notificationLog, pushSubscriptions, userSettings } from './schema/notifications';
export { referenceRates } from './schema/reference';
export { forecastSettings, goalAccounts, goals } from './schema/planning';
export { budgets, categories, categoryRules, importPresets, imports, transactions } from './schema/spending';

export { clients, invoices, businessExpenses, taxPayments, payrollSources, payrollPayments, incomeReceipts } from './schema/income';
export { bills, billRevisions, billOccurrencesTable, billAllocations, billAttention } from './schema/bills';
export { apiTokens } from './schema/api-tokens';
