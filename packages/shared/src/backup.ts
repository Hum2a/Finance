import { clientSchema, invoiceSchema, expenseSchema, taxPaymentSchema, incomePreferencesSchema } from './self-assessment';
import { z } from 'zod';
import { billSchema, billRevisionSchema, billOverrideSchema, billAllocationSchema, billAttentionSchema } from './bills';
import { payrollSourceSchema, payrollPaymentSchema } from './payroll';
import { creditBalanceSnapshotSchema, creditCardSchema, creditEntrySchema, creditStatementSchema } from './credit';
import {
  accountSchema,
  balanceSnapshotSchema,
  contributionSchema,
  providerSchema,
  rateHistorySchema,
} from './savings';
import { referenceRateSchema } from './rate-gap';
import { forecastSettingsSchema, goalSchema } from './forecast';
import { taxPreferencesSchema } from './psa';
import { calendarDateSchema } from './savings';
import {
  budgetSchema,
  categoryRuleSchema,
  categorySchema,
  importPresetSchema,
  importRecordSchema,
  transactionSchema,
} from './spending';

export const backupSchema = z.object({
  /**
   * Version 2 adds optional sections (reference rates, goals, forecast settings).
   * Version 3 adds interest payment timing and savings tax/age preferences.
   * Version 4 adds optional income records and tax-pot preferences. Older versions preserve omitted sections.
   * Version 5 adds optional bills, revisions, occurrences, allocations and attention as one group.
   * Optional bonusForTaxYear preserves Lifetime ISA contribution-year attribution.
   * A missing section leaves that data as it is. Versions 1 and 2 still restore.
   */
  version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  bills: billSchema.array().optional(), billRevisions: billRevisionSchema.array().optional(), billOccurrences: billOverrideSchema.array().optional(), billAllocations: billAllocationSchema.array().optional(), billAttention: billAttentionSchema.array().optional(),
  userSettings: taxPreferencesSchema.extend({ ...incomePreferencesSchema.partial().shape, dateOfBirth: calendarDateSchema.nullable().optional() }).optional(),
  clients: z.array(clientSchema).optional(),
  invoices: z.array(invoiceSchema).optional(),
  businessExpenses: z.array(expenseSchema).optional(),
  taxPayments: z.array(taxPaymentSchema).optional(),
  payrollSources: z.array(payrollSourceSchema).optional(),
  payrollPayments: z.array(payrollPaymentSchema).optional(),
  providers: z.array(providerSchema),
  accounts: z.array(accountSchema),
  balanceSnapshots: z.array(balanceSnapshotSchema),
  rateHistory: z.array(rateHistorySchema),
  contributions: z.array(contributionSchema),
  creditCards: z.array(creditCardSchema).optional(),
  creditEntries: z.array(creditEntrySchema).optional(),
  creditStatements: z.array(creditStatementSchema).optional(),
  // Backups from before balance snapshots restore with none.
  creditBalanceSnapshots: z.array(creditBalanceSnapshotSchema).default([]),
  referenceRates: z.array(referenceRateSchema).optional(),
  goals: z.array(goalSchema).optional(),
  forecastSettings: forecastSettingsSchema.nullable().optional(),
  categories: z.array(categorySchema).optional(),
  categoryRules: z.array(categoryRuleSchema).optional(),
  budgets: z.array(budgetSchema).optional(),
  imports: z.array(importRecordSchema).optional(),
  importPresets: z.array(importPresetSchema).optional(),
  transactions: z.array(transactionSchema).optional(),
});

export type Backup = z.infer<typeof backupSchema>;

export const restoreRequestSchema = z.object({
  confirm: z.literal(true),
  backup: backupSchema,
});

export type RestoreRequest = z.infer<typeof restoreRequestSchema>;
