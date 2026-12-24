/**
 * Review-before-save state helpers for PDF/statement imports (card statements, payslips, bills) (PRJ-2097).
 */

export type StatementDocumentKind = 'card_statement' | 'payslip' | 'bill';

export interface ExtractedStatementLine {
  readonly id: string;
  readonly date: string; // YYYY-MM-DD
  readonly label: string;
  readonly amountPence: number;
  readonly confidence: number; // 0..1
  readonly decision: 'pending' | 'approved' | 'rejected';
  readonly duplicateOfId?: string | null | undefined;
}

export interface StatementReviewSummary {
  readonly kind: StatementDocumentKind;
  readonly totalLines: number;
  readonly pendingCount: number;
  readonly approvedCount: number;
  readonly rejectedCount: number;
  readonly lowConfidenceCount: number;
  readonly duplicateCount: number;
  readonly canCommit: boolean;
  readonly approvedTotalPence: number;
}

export function summariseStatementReview(
  kind: StatementDocumentKind,
  lines: readonly ExtractedStatementLine[],
  minConfidence = 0.85,
): StatementReviewSummary {
  let pendingCount = 0;
  let approvedCount = 0;
  let rejectedCount = 0;
  let lowConfidenceCount = 0;
  let duplicateCount = 0;
  let approvedTotalPence = 0;

  for (const line of lines) {
    if (line.decision === 'pending') pendingCount += 1;
    if (line.decision === 'approved') {
      approvedCount += 1;
      approvedTotalPence += line.amountPence;
    }
    if (line.decision === 'rejected') rejectedCount += 1;
    if (line.confidence < minConfidence) lowConfidenceCount += 1;
    if (line.duplicateOfId) duplicateCount += 1;
  }

  return {
    kind,
    totalLines: lines.length,
    pendingCount,
    approvedCount,
    rejectedCount,
    lowConfidenceCount,
    duplicateCount,
    canCommit: lines.length > 0 && pendingCount === 0,
    approvedTotalPence,
  };
}

export function autoApproveHighConfidenceLines(
  lines: readonly ExtractedStatementLine[],
  minConfidence = 0.95,
): ExtractedStatementLine[] {
  return lines.map((line) => {
    if (line.decision !== 'pending') return line;
    if (line.duplicateOfId) return { ...line, decision: 'rejected' };
    if (line.confidence >= minConfidence) return { ...line, decision: 'approved' };
    return line;
  });
}
