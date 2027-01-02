import { z } from 'zod';
export * from './activity';
export * from './activity-ledger';
export * from './credit';
export * from './credit-planning';
export * from './reminders';
export * from './push';
export * from './rate-gap';
export * from './interest-earned';
export * from './forecast';
export * from './fscs';
export * from './real-returns';
export * from './rollover';
export * from './psa';
export * from './spending';
export * from './api-tokens';
export * from './bill-queries';
export * from './upcoming-cashflow';
export * from './list-queries';
export * from './net-worth';
export * from './quick-update';

export { APP_TIMEZONE, MONEY_MINOR_UNIT, RATE_UNIT } from './constants';
export { daysUntilTaxYearEnd, londonDate, taxYearEndDate, ukTaxYear } from './tax-year';
export { addCalendarDays, addCalendarMonths, calendarDaysBetween, daysInCalendarMonth, eachCalendarDate } from './calendar';
export { carryForwardBalances } from './carry-forward';
export type { BalanceObservation, CarriedBalance, CarryForwardResult } from './carry-forward';
export { ISA_LIMITS_BY_TAX_YEAR, limitsForTaxYear, isaTaxYears, summariseIsaAllowance } from './isa-allowance';
export type {
  AllowanceBucket,
  IsaAllowanceLimits,
  IsaAllowanceSummary,
  IsaSubscription,
} from './isa-allowance';
export { accountOverviewFigures, currentAerBps, currentRate, isBalanceStale, regularSaverDepositStatus } from './overview';
export type { AccountOverviewFigures, DepositStatus, RateObservation } from './overview';
export { accountOverviewRowSchema, depositStatusSchema, overviewResponseSchema } from './overview-schema';
export type { AccountOverviewRow, OverviewResponse } from './overview-schema';
export { formatBps, formatPence, parsePercentToBps, parsePoundsToPence } from './money';
export {
  DEPOSIT_GRACE_DAYS,
  REGULAR_SAVER_TERM_MONTHS,
  monthlyFactorFromAerBps,
  projectRegularSaverInterest,
  scheduledDepositDates,
  summariseRegularSaver,
} from './interest';
export type { RegularSaverSummary, SaverDeposit } from './interest';
export {
  BONUS_ENDING_DAYS,
  MATURITY_WINDOW_DAYS,
  allocateBalances,
  bonusEndingSoon,
  historyRange,
  lowestAerCandidates,
  maturingAccounts,
} from './dashboard';
export type { AerCandidate, AllocationSlice, BonusWatch, MaturingAccount } from './dashboard';
export { balanceHistoryResponseSchema, isaAllowanceResponseSchema } from './dashboard-schema';
export type { BalanceHistoryResponse, CarriedBalancePoint, IsaAllowanceResponse } from './dashboard-schema';
export {
  accountBalanceSnapshotInputSchema,
  balanceBulkItemSchema,
  balanceBulkSchema,
  balanceHistoryQuerySchema,
  isaAllowanceQuerySchema,
  savingsListQuerySchema,
  unwrapBulkBody,
} from './requests';
export type { BalanceBulkItem, BalanceHistoryQuery } from './requests';
export {
  ACCOUNT_SOURCES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  CONNECTION_STATUSES,
  ISA_TYPES,
  SYNC_SOURCES,
  accountCreateSchema,
  accountSchema,
  accountSourceSchema,
  accountInterestPaymentDefault,
  connectionStatusSchema,
  interestPaymentSchema,
  isConnectionStale,
  accountStatusSchema,
  accountTypeSchema,
  accountUpdateSchema,
  syncSourceSchema,
  balanceSnapshotCreateSchema,
  balanceSnapshotSchema,
  basisPointsSchema,
  calendarDateSchema,
  contributionCreateSchema,
  contributionSchema,
  contributionUpdateSchema,
  isaTypeSchema,
  penceSchema,
  providerCreateSchema,
  providerSchema,
  providerUpdateSchema,
  rateHistoryCreateSchema,
  rateHistorySchema,
  rateHistoryUpdateSchema,
  taxYearSchema,
} from './savings';
export type {
  AccountSource,
  AccountStatus,
  AccountType,
  BalanceSnapshot,
  BalanceSnapshotCreate,
  Contribution,
  ContributionCreate,
  ContributionUpdate,
  IsaType,
  InterestPayment,
  Provider,
  ProviderCreate,
  ProviderUpdate,
  RateHistory,
  RateHistoryCreate,
  RateHistoryUpdate,
  SavingsAccount,
  SavingsAccountCreate,
  SavingsAccountUpdate,
} from './savings';

export { AUDIT_ACTIONS, auditActionSchema, auditEventSchema, auditListSchema } from './audit';
export type { AuditEvent, AuditList } from './audit';
export { backupSchema, restoreRequestSchema } from './backup';
export type { Backup, RestoreRequest } from './backup';
export { SECURITY_HEADERS, applySecurityHeaders, cloudflareHeadersFile } from './headers';

export const healthResponseSchema = z.object({
  ok: z.literal(true),
});

export const deepHealthResponseSchema = z.object({
  ok: z.boolean(),
  checks: z.object({
    db: z.enum(['ok', 'error']),
    migrations: z.enum(['ok', 'restricted', 'error']),
    kv: z.enum(['ok', 'missing']),
    resend: z.enum(['configured', 'missing']),
  }),
});

export type DeepHealthResponse = z.infer<typeof deepHealthResponseSchema>;

export * from './lifetime-isa';

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const LOGIN_MESSAGE = "If this address is registered, you'll get an email.";

export const RATE_LIMIT_MESSAGE = 'Too many sign-in requests. Try again later.';

export const loginRequestSchema = z.object({
  email: z.string().trim().email(),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

export * from './self-assessment';
export * from './payroll';
export * from './tax-code';
export * from './take-home';
export * from './report';
export * from './penny-challenge';
export { pennyChallengeConfigSchema, pennyChallengeSchema } from './savings';
export type { PennyChallenge, PennyChallengeConfig } from './savings';
export * from './bills';
export * from './bill-tools';
export * from './bill-qol';
export * from './bills-view';
export * from './cashflow-insights';
export * from './planning-insights';
export * from './automation-insights';
export * from './money-os';
export * from './today';
export * from './finance-audit-helpers';
export * from './token-governance';
export * from './backup-drill';
export * from './session-security';
export * from './webhooks';
export * from './token-scopes';
export * from './import-mapper';
export * from './statement-review';
export * from './calendar-feed';
export * from './benchmarks';
export * from './freelance-expenses';
export * from './subscription-assistant';
export * from './global-search';
export * from './onboarding';
export * from './navigation-shortcuts';
export * from './trash-undo';
export * from './a11y-checks';
export * from './dashboard-widgets';
export * from './manual-assets';
export * from './share-links';
export * from './report-pack';
export * from './pagination';
export * from './export-stream';
export * from './cache-budget';
export * from './telemetry';
export * from './load-test-scenarios';
