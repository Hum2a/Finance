import {
  buildTaxYearReport,
  londonDate,
  REPORT_CSV_COLUMNS,
  reportTaxYearPath,
  reportTaxYearPathSchema,
  taxYearReportCsvRows,
} from '@finance/shared';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { toCsv } from '../export/csv';
import { loadReminderContext } from '../notifications/service';
import { actor, parseInput } from '../savings/http';

export function registerReportRoutes(app: Hono<ApiEnv>) {
  app.get('/api/reports/:taxYear', async (c) => {
    const path = c.req.param('taxYear');
    const csv = path.endsWith('.csv');
    const year = parseInput(
      reportTaxYearPathSchema,
      csv ? path.slice(0, -4) : path
    );
    const { db, userId } = actor(c);
    const input = await loadReminderContext(db, userId, londonDate());
    const report = buildTaxYearReport(input, year);
    c.header('Cache-Control', 'no-store');
    if (!csv) return c.json(report);
    // Spreadsheet-safe text; numeric pence remain numeric, including negative changes.
    const rows = taxYearReportCsvRows(report).map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          typeof value === 'string' && /^[\s]*[=+@-]/.test(value)
            ? `'${value}`
            : value,
        ])
      )
    );
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header(
      'Content-Disposition',
      `attachment; filename="finance-tax-year-${reportTaxYearPath(year)}.csv"`
    );
    return c.body(`\uFEFF${toCsv(REPORT_CSV_COLUMNS, rows)}`);
  });
}
