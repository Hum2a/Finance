import { bills, billRevisions, billOccurrencesTable, billAllocations, billAttention } from './bills';
import { clients, invoices, businessExpenses, taxPayments, payrollSources, payrollPayments } from './income';
import { auditEvents } from './audit';
import { notificationLog, pushSubscriptions, userSettings } from './notifications';
import { creditBalanceSnapshots, creditCards, creditEntries, creditStatements } from './credit';
import { authSchema } from './auth';
import {
  accounts,
  balanceSnapshots,
  contributions,
  providers,
  rateHistory,
} from './savings';
import { referenceRates } from './reference';
import { forecastSettings, goalAccounts, goals } from './planning';
import { budgets, categories, categoryRules, importPresets, imports, transactions } from './spending';
import { AUTH_SCHEMA_SQL } from './sql';
import { apiTokens } from './api-tokens';

export const schema = {
  bills, billRevisions, billOccurrencesTable, billAllocations, billAttention,
  clients, invoices, businessExpenses, taxPayments, payrollSources, payrollPayments,
  ...authSchema,
  providers,
  accounts,
  balanceSnapshots,
  rateHistory,
  contributions,
  auditEvents,
  notificationLog,
  pushSubscriptions,
  userSettings,
  creditCards,
  creditEntries,
  creditStatements,
  creditBalanceSnapshots,
  referenceRates,
  goals,
  goalAccounts,
  forecastSettings,
  categories,
  categoryRules,
  imports,
  transactions,
  budgets,
  importPresets,
  apiTokens,
};

export { account, authSchema, passkey, session, user, verification } from './auth';
export {
  accountSourceEnum,
  accountSourceValues,
  accountStatusEnum,
  accountStatusValues,
  accountTypeEnum,
  accountTypeValues,
  accounts,
  balanceSnapshots,
  contributions,
  isaTypeEnum,
  isaTypeValues,
  providers,
  rateHistory,
} from './savings';
export { auditEvents } from './audit';
export { notificationLog, userSettings } from './notifications';
export { creditBalanceSnapshots, creditCards, creditEntries, creditStatements } from './credit';
export { referenceRates } from './reference';
export { forecastSettings, goalAccounts, goals } from './planning';
export { budgets, categories, categoryRules, importPresets, imports, transactions } from './spending';
export { AUTH_SCHEMA_SQL };

export { clients, invoices, businessExpenses, taxPayments, payrollSources, payrollPayments } from './income';
export { bills, billRevisions, billOccurrencesTable, billAllocations, billAttention } from './bills';
export { apiTokens } from './api-tokens';
