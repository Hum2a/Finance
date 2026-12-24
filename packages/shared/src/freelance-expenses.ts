/**
 * Freelance expense capture helpers: merchant category defaults and receipt checks (PRJ-2119).
 */

export type FreelanceExpenseCategory =
  | 'software'
  | 'hosting_cloud'
  | 'hardware'
  | 'travel'
  | 'office'
  | 'professional_fees'
  | 'marketing'
  | 'telecoms'
  | 'other';

const MERCHANT_CATEGORY_RULES: readonly [RegExp, FreelanceExpenseCategory][] = [
  [/cloudflare|vercel|netlify|neon|aws|hetzner|digitalocean|github/i, 'hosting_cloud'],
  [/openai|anthropic|figma|notion|linear|adobe|jetbrains|1password/i, 'software'],
  [/apple|currys|scan|amazon/i, 'hardware'],
  [/tfl|trainline|uber|lner|gwr|avanti/i, 'travel'],
  [/vodafone|ee |o2 |three|giffgaff|bt broadband|virgin media/i, 'telecoms'],
  [/hmrc|accountant|xero|freeagent|insurance/i, 'professional_fees'],
  [/meta ads|google ads|mailchimp|resend/i, 'marketing'],
];

export function suggestFreelanceCategory(merchant: string, description = ''): FreelanceExpenseCategory {
  const haystack = `${merchant} ${description}`.trim();
  for (const [pattern, category] of MERCHANT_CATEGORY_RULES) {
    if (pattern.test(haystack)) return category;
  }
  return 'other';
}

export interface FreelanceExpenseDraft {
  readonly id: string;
  readonly date: string; // YYYY-MM-DD
  readonly merchant: string;
  readonly amountPence: number;
  readonly category: FreelanceExpenseCategory;
  readonly hasReceipt: boolean;
  readonly taxDeductible: boolean;
}

export function summariseFreelanceExpenses(expenses: readonly FreelanceExpenseDraft[]): {
  readonly totalPence: number;
  readonly deductiblePence: number;
  readonly missingReceiptCount: number;
  readonly missingReceiptPence: number;
  readonly byCategoryPence: Record<string, number>;
} {
  let totalPence = 0;
  let deductiblePence = 0;
  let missingReceiptCount = 0;
  let missingReceiptPence = 0;
  const byCategoryPence: Record<string, number> = {};

  for (const e of expenses) {
    totalPence += e.amountPence;
    if (e.taxDeductible) deductiblePence += e.amountPence;
    if (!e.hasReceipt) {
      missingReceiptCount += 1;
      missingReceiptPence += e.amountPence;
    }
    byCategoryPence[e.category] = (byCategoryPence[e.category] ?? 0) + e.amountPence;
  }

  return { totalPence, deductiblePence, missingReceiptCount, missingReceiptPence, byCategoryPence };
}
