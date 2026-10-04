import {
  businessExpenses,
  clients,
  invoices,
  taxPayments,
  payrollSources, payrollPayments,
  type FinanceAuthDb,
} from '@finance/db';
import { accountCategory, type Backup } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { HttpError } from '../savings/http';

const sections = [
  'clients',
  'invoices',
  'businessExpenses',
  'taxPayments',
] as const;
export function assertIncomeBackup(backup: Backup) {
  if ((backup.payrollSources !== undefined) !== (backup.payrollPayments !== undefined)) throw new HttpError(400, 'Include both payroll sections, or neither.');
  const sources = new Map((backup.payrollSources ?? []).map((s) => [s.id, s]));
  if (sources.size !== backup.payrollSources?.length && backup.payrollSources) throw new HttpError(400, 'Duplicate payroll source id.');
  const paymentIds = new Set<string>(), months = new Set<string>();
  for (const p of backup.payrollPayments ?? []) {
    const source = sources.get(p.sourceId);
    if (!source || p.paidOn < source.startedOn) throw new HttpError(400, 'Payroll source is missing or payment predates it.');
    const month = `${p.sourceId}:${p.periodMonth}`;
    if (paymentIds.has(p.id) || (p.periodMonth && months.has(month))) throw new HttpError(400, 'Duplicate payroll payment or period.');
    paymentIds.add(p.id); if (p.periodMonth) months.add(month);
  }
  const present = sections.filter((key) => backup[key] !== undefined);
  if (present.length && present.length !== sections.length)
    throw new HttpError(400, 'Include every income section, or none.');
  for (const key of sections) {
    const ids = (backup[key] ?? []).map((r) => r.id);
    if (new Set(ids).size !== ids.length)
      throw new HttpError(400, `Duplicate ${key} id.`);
  }
  const clientIds = new Set((backup.clients ?? []).map((c) => c.id));
  if ((backup.invoices ?? []).some((r) => !clientIds.has(r.clientId)))
    throw new HttpError(400, 'Invoice client is missing.');
  const numbers = (backup.invoices ?? []).map((r) => r.number);
  if (new Set(numbers).size !== numbers.length)
    throw new HttpError(400, 'Duplicate invoice number.');
  const potId = backup.userSettings?.taxPotAccountId;
  if (
    potId &&
    !backup.accounts.some(
      (a) => a.id === potId && !a.archivedAt && accountCategory(a) === 'cash'
    )
  )
    throw new HttpError(
      400,
      'Tax pot must refer to a cash account in this backup.'
    );
}
export async function restoreIncome(
  db: Pick<FinanceAuthDb, 'delete' | 'insert'>,
  userId: string,
  backup: Backup
) {
  if (backup.payrollSources) {
    await db.delete(payrollPayments).where(eq(payrollPayments.userId, userId));
    await db.delete(payrollSources).where(eq(payrollSources.userId, userId));
    if (backup.payrollSources.length) await db.insert(payrollSources).values(backup.payrollSources.map((r) => ({ ...r, userId, archivedAt: r.archivedAt ? new Date(r.archivedAt) : null })));
    if (backup.payrollPayments?.length) await db.insert(payrollPayments).values(backup.payrollPayments.map((r) => ({ ...r, userId })));
  }
  // Older backups do not contain this independent area; leave it intact.
  if (!backup.clients) return;
  await db.delete(invoices).where(eq(invoices.userId, userId));
  await db.delete(clients).where(eq(clients.userId, userId));
  await db.delete(businessExpenses).where(eq(businessExpenses.userId, userId));
  await db.delete(taxPayments).where(eq(taxPayments.userId, userId));
  if (backup.clients.length)
    await db
      .insert(clients)
      .values(
        backup.clients.map((r) => ({
          ...r,
          userId,
          archivedAt: r.archivedAt ? new Date(r.archivedAt) : null,
        }))
      );
  if (backup.invoices?.length)
    await db
      .insert(invoices)
      .values(backup.invoices.map((r) => ({ ...r, userId })));
  if (backup.businessExpenses?.length)
    await db
      .insert(businessExpenses)
      .values(backup.businessExpenses.map((r) => ({ ...r, userId })));
  if (backup.taxPayments?.length)
    await db
      .insert(taxPayments)
      .values(backup.taxPayments.map((r) => ({ ...r, userId })));
}
