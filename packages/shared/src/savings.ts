import { z } from 'zod';
import { ukTaxYear } from './tax-year';
import { addCalendarDays } from './calendar';

export const ACCOUNT_TYPES = [
  'regular_saver',
  'easy_access',
  'notice',
  'fixed_term',
  'cash_isa',
  'stocks_shares_isa',
  'lifetime_isa',
  'current_account',
  'other',
  'pension_workplace',
  'pension_sipp',
  'loan',
  'student_loan',
  'mortgage',
  'other_liability',
] as const;

export const ISA_TYPES = ['cash', 'stocks_shares', 'lifetime', 'innovative_finance'] as const;

export const ACCOUNT_STATUSES = ['active', 'matured', 'closed'] as const;

export const ACCOUNT_SOURCES = ['manual', 'api'] as const;

export const accountTypeSchema = z.enum(ACCOUNT_TYPES);
export const isaTypeSchema = z.enum(ISA_TYPES);
export const accountStatusSchema = z.enum(ACCOUNT_STATUSES);
export const accountSourceSchema = z.enum(ACCOUNT_SOURCES);
export const interestPaymentSchema = z.enum(['monthly', 'annually', 'at_maturity']);
export type InterestPayment = z.infer<typeof interestPaymentSchema>;
export function accountInterestPaymentDefault(type: AccountType): InterestPayment {
  return type === 'fixed_term' || type === 'regular_saver' ? 'at_maturity' : 'monthly';
}

export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [yearText, monthText, dayText] = value.split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  }, 'Invalid calendar date');

export const taxYearSchema = z
  .string()
  .regex(/^\d{4}\/\d{2}$/)
  .refine((value) => {
    const [startText, endText] = value.split('/');
    return Number(endText) === (Number(startText) + 1) % 100;
  }, 'Tax year end must be the following year');

export const pennyChallengeConfigSchema = z.object({
  enabled: z.boolean(),
  startOn: calendarDateSchema,
  lengthDays: z.union([z.literal(364), z.literal(365)]),
  incrementPence: z.number().int().min(1).max(100),
  openingBalancePence: z.number().int().min(0).max(2_147_483_647),
  multiplier: z.number().int().min(1).max(10).optional(),
  schedule: z
    .array(
      z.object({
        fromDay: z.number().int().min(1).max(365),
        multiplier: z.number().int().min(1).max(10),
      }).strict()
    )
    .max(24)
    .optional(),
  fundingAccountId: z.string().min(1).nullable().optional(),
}).strict();

/** The cursor is server-managed and is never accepted by configuration endpoints. */
export const pennyChallengeSchema = pennyChallengeConfigSchema.extend({
  processedThrough: calendarDateSchema.nullable(),
}).superRefine((value, ctx) => {
  if (value.processedThrough && (value.processedThrough < addCalendarDays(value.startOn, -1) ||
    value.processedThrough > addCalendarDays(value.startOn, value.lengthDays - 1))) {
    ctx.addIssue({ code: 'custom', path: ['processedThrough'], message: 'Challenge checkpoint is outside its dates.' });
  }
});
export type PennyChallenge = z.infer<typeof pennyChallengeSchema>;
export type PennyChallengeConfig = z.infer<typeof pennyChallengeConfigSchema>;

/** Integer pence. */
export const penceSchema = z.number().int();

/** Integer basis points. 5.25% AER is 525. */
export const basisPointsSchema = z.number().int().nonnegative();

const idSchema = z.string().min(1);

export const providerSchema = z.object({
  id: idSchema,
  userId: idSchema,
  name: z.string().min(1),
  colour: z.string().min(1),
  notes: z.string().nullable(),
  /** FSCS banking licence group; providers with the same value share one limit. */
  licenceGroup: z.string().trim().min(1).max(80).nullable().default(null),
  archivedAt: z.string().datetime().nullable(),
});

export const providerCreateSchema = providerSchema.omit({ id: true, userId: true, archivedAt: true });

export const providerUpdateSchema = providerCreateSchema
  .partial()
  .extend({
    archivedAt: z.string().datetime().nullable().optional(),
  })
  .refine(hasUpdate, { message: 'No fields to update' });

export const SYNC_SOURCES = ['emma', 'enable_banking', 'manual', 'api'] as const;
export const CONNECTION_STATUSES = ['working', 'bank_down', 'needs_renewal', 'manual'] as const;
export const syncSourceSchema = z.enum(SYNC_SOURCES);
export const connectionStatusSchema = z.enum(CONNECTION_STATUSES);

export function isConnectionStale(status: string | null | undefined): boolean {
  return status === 'bank_down' || status === 'needs_renewal';
}

const accountFields = z.object({
  id: idSchema,
  userId: idSchema,
  providerId: idSchema,
  name: z.string().min(1),
  type: accountTypeSchema,
  isIsa: z.boolean(),
  isaType: isaTypeSchema.nullable(),
  isFlexibleIsa: z.boolean(),
  openedOn: calendarDateSchema,
  interestPayment: interestPaymentSchema.optional(),
  maturesOn: calendarDateSchema.nullable(),
  noticeDays: z.number().int().positive().nullable(),
  monthlyLimitPence: penceSchema.nonnegative().nullable(),
  depositDay: z.number().int().min(1).max(31).nullable(),
  fundingAccountId: z.string().min(1).nullable().optional(),
  status: accountStatusSchema,
  source: accountSourceSchema,
  externalId: z.string().min(1).nullable(),
  syncSource: syncSourceSchema.nullable().optional(),
  lastSyncedAt: z.string().datetime().nullable().optional(),
  connectionStatus: connectionStatusSchema.default('manual'),
  connectionCheckedAt: z.string().datetime().nullable().optional(),
  rolledIntoAccountId: z.string().min(1).nullable().default(null),
  staleAfterDays: z.number().int().min(1).max(3660).default(30),
  aprBps: z.number().int().min(0).max(100_000).nullable().default(null),
  monthlyPaymentPence: penceSchema.nonnegative().nullable().default(null),
  endsOn: calendarDateSchema.nullable().default(null),
  pennyChallenge: pennyChallengeSchema.nullable().optional(),
  sortOrder: z.number().int().nonnegative(),
  notes: z.string().nullable(),
  createdAt: z.string().datetime(),
  archivedAt: z.string().datetime().nullable(),
});

export const accountSchema = accountFields.superRefine(refineIsa).transform((row) => ({
  ...row, interestPayment: row.interestPayment ?? accountInterestPaymentDefault(row.type),
}));

export const accountCreateSchema = accountFields
  .omit({ id: true, userId: true, createdAt: true, pennyChallenge: true })
  .extend({
    isFlexibleIsa: z.boolean().default(false),
    maturesOn: calendarDateSchema.nullable().default(null),
    noticeDays: z.number().int().positive().nullable().default(null),
    monthlyLimitPence: penceSchema.nonnegative().nullable().default(null),
    depositDay: z.number().int().min(1).max(31).nullable().default(null),
    fundingAccountId: z.string().min(1).nullable().optional(),
    status: accountStatusSchema.default('active'),
    source: accountSourceSchema.default('manual'),
    externalId: z.string().min(1).nullable().default(null),
    syncSource: syncSourceSchema.nullable().optional(),
    lastSyncedAt: z.string().datetime().nullable().optional(),
    connectionStatus: connectionStatusSchema.default('manual'),
    connectionCheckedAt: z.string().datetime().nullable().optional(),
    rolledIntoAccountId: z.string().min(1).nullable().default(null),
    sortOrder: z.number().int().nonnegative().default(0),
    notes: z.string().nullable().default(null),
    archivedAt: z.string().datetime().nullable().default(null),
  })
  .superRefine(refineIsa).transform((row) => ({
    ...row, interestPayment: row.interestPayment ?? accountInterestPaymentDefault(row.type),
  }));

export const accountUpdateSchema = accountFields
  .omit({ id: true, userId: true, createdAt: true, pennyChallenge: true })
  .partial()
  .refine(hasUpdate, { message: 'No fields to update' });

export const balanceSnapshotSchema = z.object({
  id: idSchema,
  userId: idSchema,
  accountId: idSchema,
  balancePence: penceSchema,
  recordedOn: calendarDateSchema,
  note: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export const balanceSnapshotCreateSchema = balanceSnapshotSchema
  .omit({ id: true, userId: true, createdAt: true })
  .extend({
    note: z.string().nullable().default(null),
  });

const rateHistoryFields = z.object({
  id: idSchema,
  userId: idSchema,
  accountId: idSchema,
  aerBps: basisPointsSchema,
  effectiveFrom: calendarDateSchema,
  isBonus: z.boolean(),
  bonusEndsOn: calendarDateSchema.nullable(),
});

export const rateHistorySchema = rateHistoryFields.superRefine(refineBonus);

export const rateHistoryCreateSchema = rateHistoryFields
  .omit({ id: true, userId: true })
  .extend({
    isBonus: z.boolean().default(false),
    bonusEndsOn: calendarDateSchema.nullable().default(null),
  })
  .superRefine(refineBonus);

export const rateHistoryUpdateSchema = rateHistoryFields
  .omit({ id: true, userId: true })
  .partial()
  .refine(hasUpdate, { message: 'No fields to update' });

const contributionFields = z.object({
  id: idSchema,
  userId: idSchema,
  accountId: idSchema,
  amountPence: penceSchema,
  contributedOn: calendarDateSchema,
  taxYear: taxYearSchema,
  isIsaSubscription: z.boolean(),
  note: z.string().nullable(),
  kind: z.enum(['deposit', 'withdrawal', 'interest', 'government_bonus', 'fee', 'transfer_in', 'transfer_out', 'adjustment', 'card_payment']).optional(),
  bonusForTaxYear: taxYearSchema.nullable().optional(),
  affectsBalance: z.boolean().default(false),
  isPlanned: z.boolean().default(false),
  transferId: z.string().nullable().default(null),
  isaTreatment: z.enum(['none', 'subscription', 'flexible_withdrawal', 'flexible_replacement']).optional(),
});

export const contributionSchema = contributionFields.superRefine(refineTaxYear).transform((value) => ({ ...value, ...normaliseContribution(value) }));

export const contributionCreateSchema = contributionFields
  .omit({ id: true, userId: true })
  .extend({
    isIsaSubscription: z.boolean().default(false),
    note: z.string().nullable().default(null),
  })
  .superRefine(refineTaxYear).transform((value) => ({ ...value, ...normaliseContribution(value) }));

export const contributionUpdateSchema = contributionFields
  .omit({ id: true, userId: true })
  .partial()
  .refine(hasUpdate, { message: 'No fields to update' });

function normaliseContribution(value: { amountPence: number; kind?: 'deposit' | 'withdrawal' | 'interest' | 'government_bonus' | 'fee' | 'transfer_in' | 'transfer_out' | 'adjustment' | 'card_payment' | undefined; isIsaSubscription: boolean; isaTreatment?: 'none' | 'subscription' | 'flexible_withdrawal' | 'flexible_replacement' | undefined }) {
  return { kind: value.kind ?? (value.amountPence < 0 ? 'withdrawal' as const : 'deposit' as const), isaTreatment: value.isaTreatment ?? (value.isIsaSubscription ? (value.amountPence < 0 ? 'flexible_withdrawal' as const : 'subscription' as const) : 'none' as const) };
}

function hasUpdate(value: Record<string, unknown>): boolean {
  return Object.values(value).some((item) => item !== undefined);
}

function expectedIsaType(type: (typeof ACCOUNT_TYPES)[number]) {
  if (type === 'cash_isa') return 'cash' as const;
  if (type === 'stocks_shares_isa') return 'stocks_shares' as const;
  if (type === 'lifetime_isa') return 'lifetime' as const;
  return null;
}

function refineIsa(
  value: {
    type: (typeof ACCOUNT_TYPES)[number];
    isIsa: boolean;
    isaType: (typeof ISA_TYPES)[number] | null;
    isFlexibleIsa: boolean;
  },
  ctx: z.RefinementCtx,
) {
  const expected = expectedIsaType(value.type);
  if (expected) {
    if (!value.isIsa || value.isaType !== expected) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isaType'],
        message: `${value.type} must be an ISA of type ${expected}`,
      });
    }
    return;
  }

  if (!value.isIsa) {
    if (value.isaType != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isaType'],
        message: 'isaType is only set when isIsa is true',
      });
    }
    if (value.isFlexibleIsa) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isFlexibleIsa'],
        message: 'A flexible ISA flag requires isIsa',
      });
    }
    return;
  }

  if (value.isaType == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['isaType'],
      message: 'An ISA needs an isaType',
    });
  }
}

function refineBonus(
  value: { isBonus: boolean; bonusEndsOn: string | null },
  ctx: z.RefinementCtx,
) {
  if (value.isBonus && value.bonusEndsOn == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['bonusEndsOn'],
      message: 'A bonus rate needs an end date',
    });
  }
  if (!value.isBonus && value.bonusEndsOn != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['bonusEndsOn'],
      message: 'Only a bonus rate has an end date',
    });
  }
}

function refineTaxYear(
  value: { contributedOn: string; taxYear: string; kind?: string | undefined; bonusForTaxYear?: string | null | undefined; amountPence?: number; affectsBalance?: boolean; isaTreatment?: string | undefined; isIsaSubscription?: boolean },
  ctx: z.RefinementCtx,
) {
  if (value.kind === 'government_bonus' && (!value.affectsBalance || value.isaTreatment !== 'none' || value.isIsaSubscription || (value.amountPence ?? 0) <= 0))
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Government bonuses must be positive, affect the balance and not use ISA allowance.' });
  if (value.kind !== 'government_bonus' && value.bonusForTaxYear != null)
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Only government bonuses have a contribution tax year.' });
  if (!calendarDateSchema.safeParse(value.contributedOn).success) return;
  if (value.taxYear !== ukTaxYear(value.contributedOn)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['taxYear'],
      message: 'taxYear must be the UK tax year of contributedOn (6 April)',
    });
  }
}

export type AccountType = z.infer<typeof accountTypeSchema>;
export type IsaType = z.infer<typeof isaTypeSchema>;
export type AccountStatus = z.infer<typeof accountStatusSchema>;
export type AccountSource = z.infer<typeof accountSourceSchema>;
export type Provider = z.infer<typeof providerSchema>;
export type ProviderCreate = z.infer<typeof providerCreateSchema>;
export type ProviderUpdate = z.infer<typeof providerUpdateSchema>;
export type SavingsAccount = z.infer<typeof accountSchema>;
export type SavingsAccountCreate = z.infer<typeof accountCreateSchema>;
export type SavingsAccountUpdate = z.infer<typeof accountUpdateSchema>;
export type BalanceSnapshot = z.infer<typeof balanceSnapshotSchema>;
export type BalanceSnapshotCreate = z.infer<typeof balanceSnapshotCreateSchema>;
export type RateHistory = z.infer<typeof rateHistorySchema>;
export type RateHistoryCreate = z.infer<typeof rateHistoryCreateSchema>;
export type RateHistoryUpdate = z.infer<typeof rateHistoryUpdateSchema>;
export type Contribution = z.infer<typeof contributionSchema>;
export type ContributionCreate = z.infer<typeof contributionCreateSchema>;
export type ContributionUpdate = z.infer<typeof contributionUpdateSchema>;
