import { clients, invoices, payrollPayments, payrollSources, user } from '@finance/db';
import { invoiceSchema, londonDate, payrollBulkInputSchema, payrollPaymentInputSchema, payrollPaymentSchema, payrollSourceInputSchema, payrollSourceSchema, quickContractInputSchema } from '@finance/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { Hono } from 'hono';
import type { ApiEnv } from '../app';
import { recordAudit } from '../audit';
import { actor, HttpError, parseInput, readJson, write } from '../savings/http';

export function registerPayrollRoutes(app: Hono<ApiEnv>) {
  for (const method of ['post', 'patch'] as const) {
    app[method](method === 'post' ? '/api/payroll/sources' : '/api/payroll/sources/:id', async (c) => {
      const { db, userId } = actor(c);
      const input = parseInput(payrollSourceInputSchema, await readJson(c));
      const row = await write(() => db.transaction(async (tx) => {
        if (method === 'patch') {
          const [source] = await tx.select({ id: payrollSources.id }).from(payrollSources).where(and(eq(payrollSources.userId, userId), eq(payrollSources.id, c.req.param('id')))).for('update');
          if (!source) throw new HttpError(404, 'Income source not found.');
          const previous = await tx.select().from(payrollPayments).where(and(eq(payrollPayments.userId, userId), eq(payrollPayments.sourceId, c.req.param('id'))));
          if (previous.some((p) => p.paidOn < input.startedOn)) throw new HttpError(400, 'Start date cannot follow a recorded payment.');
        }
        const [saved] = await (method === 'post' ? tx.insert(payrollSources).values({ id: crypto.randomUUID(), userId, ...input })
          : tx.update(payrollSources).set(input).where(and(eq(payrollSources.userId, userId), eq(payrollSources.id, c.req.param('id'))))).returning();
        if (!saved) throw new HttpError(404, 'Income source not found.');
        await recordAudit(tx, { userId, action: 'bulk_update', entity: 'payroll_source', entityId: saved.id });
        return saved;
      }));
      return c.json(payrollSourceSchema.parse({ ...row, archivedAt: row.archivedAt?.toISOString() ?? null }), method === 'post' ? 201 : 200);
    });
  }
  app.delete('/api/payroll/sources/:id', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const [row] = await tx.update(payrollSources).set({ archivedAt: new Date() }).where(and(eq(payrollSources.userId, userId), eq(payrollSources.id, c.req.param('id')))).returning();
      if (!row) throw new HttpError(404, 'Income source not found.');
      await recordAudit(tx, { userId, action: 'delete', entity: 'payroll_source', entityId: row.id });
    });
    return c.json({ archived: true });
  });
  app.post('/api/payroll/sources/:id/restore', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const [row] = await tx.update(payrollSources).set({ archivedAt: null }).where(and(eq(payrollSources.userId, userId), eq(payrollSources.id, c.req.param('id')))).returning();
      if (!row) throw new HttpError(404, 'Income source not found.');
      await recordAudit(tx, { userId, action: 'bulk_update', entity: 'payroll_source', entityId: row.id });
    });
    return c.json({ restored: true });
  });
  app.post('/api/payroll/payments/bulk', async (c) => {
    const { db, userId } = actor(c);
    // PRJ-2523: accept a raw array or { items } as well as { requestId, payments }.
    // A raw array has nowhere to carry a requestId, so derive a deterministic
    // one from the payload hash: retrying the same array stays idempotent.
    const rawBody: unknown = await readJson(c);
    let body: unknown = rawBody;
    if (Array.isArray(rawBody)) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rawBody)));
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
      const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
      body = { requestId: uuid, payments: rawBody };
    } else if (rawBody && typeof rawBody === 'object' && 'items' in rawBody && !('payments' in rawBody)) {
      const { items, ...rest } = rawBody as Record<string, unknown>;
      body = { ...rest, payments: items };
    }
    const input = parseInput(payrollBulkInputSchema, body);
    const saved = await write(() => db.transaction(async (tx) => {
      // Lock in a stable order; a unique source/month constraint also protects concurrent saves.
      const sources = await tx.select().from(payrollSources).where(eq(payrollSources.userId, userId)).orderBy(payrollSources.id).for('update');
      const ids = input.payments.map((_, i) => `${input.requestId}:${i}`);
      const previous = await tx.select().from(payrollPayments).where(and(eq(payrollPayments.userId, userId), inArray(payrollPayments.id, ids)));
      if (previous.length) {
        if (previous.length !== input.payments.length || input.payments.some((p, i) => {
          const old = previous.find((r) => r.id === ids[i]);
          return !old || Object.entries(p).some(([key, value]) => old[key as keyof typeof old] !== value);
        })) throw new HttpError(409, 'This save has already completed with different values. Refresh your income records.');
        return ids.map((id) => previous.find((r) => r.id === id)!);
      }
      for (const payment of input.payments) {
        const source = sources.find((s) => s.id === payment.sourceId);
        if (!source) throw new HttpError(404, 'Income source not found.');
        if (source.archivedAt) throw new HttpError(400, 'Restore this source before adding pay.');
        if (payment.paidOn > londonDate() || payment.paidOn < source.startedOn) throw new HttpError(400, 'Choose a received date from the role start through today.');
      }
      const rows = await tx.insert(payrollPayments).values(input.payments.map((p, i) => ({ ...p, userId, id: ids[i]! }))).returning();
      await recordAudit(tx, { userId, action: 'bulk_update', entity: 'payroll_payment', detail: { count: rows.length } });
      return rows;
    }));
    return c.json(saved.map((r) => payrollPaymentSchema.parse(r)), 201);
  });
  app.patch('/api/payroll/payments/:id', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(payrollPaymentInputSchema, await readJson(c));
    const row = await write(() => db.transaction(async (tx) => {
      const [source] = await tx.select().from(payrollSources).where(and(eq(payrollSources.userId, userId), eq(payrollSources.id, input.sourceId))).for('update');
      if (!source) throw new HttpError(404, 'Income source not found.');
      if (input.paidOn > londonDate() || input.paidOn < source.startedOn) throw new HttpError(400, 'Choose a received date from the role start through today.');
      const [saved] = await tx.update(payrollPayments).set(input).where(and(eq(payrollPayments.userId, userId), eq(payrollPayments.id, c.req.param('id')))).returning();
      if (!saved) throw new HttpError(404, 'Payment not found.');
      await recordAudit(tx, { userId, action: 'bulk_update', entity: 'payroll_payment', entityId: saved.id });
      return saved;
    }));
    return c.json(payrollPaymentSchema.parse(row));
  });
  app.delete('/api/payroll/payments/:id', async (c) => {
    const { db, userId } = actor(c);
    await db.transaction(async (tx) => {
      const [row] = await tx.delete(payrollPayments).where(and(eq(payrollPayments.userId, userId), eq(payrollPayments.id, c.req.param('id')))).returning();
      if (!row) throw new HttpError(404, 'Payment not found.');
      await recordAudit(tx, { userId, action: 'delete', entity: 'payroll_payment', entityId: row.id });
    });
    return c.body(null, 204);
  });
  app.post('/api/income/contract-payment', async (c) => {
    const { db, userId } = actor(c);
    const input = parseInput(quickContractInputSchema, await readJson(c));
    if (input.paidOn > londonDate()) throw new HttpError(400, 'Record contract pay only after it arrives.');
    const saved = await db.transaction(async (tx) => {
      // Serialize client creation and safe retries for this person, including new client names.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('update');
      const [previous] = await tx.select().from(invoices).where(and(eq(invoices.userId, userId), eq(invoices.id, input.requestId)));
      if (previous) {
        const [previousClient] = await tx.select({ name: clients.name }).from(clients).where(and(eq(clients.userId, userId), eq(clients.id, previous.clientId)));
        if (input.clientName && previousClient?.name !== input.clientName) throw new HttpError(409, 'This contract payment is already saved for a different client.');
        if (previous.paidOn !== input.paidOn || previous.amountPence !== input.amountPence || previous.notes !== input.notes || (input.clientId && previous.clientId !== input.clientId)) throw new HttpError(409, 'This contract payment is already saved. Refresh your income records.');
        return previous;
      }
      let clientId = input.clientId;
      if (clientId) {
        const [client] = await tx.select().from(clients).where(and(eq(clients.userId, userId), eq(clients.id, clientId)));
        if (!client || client.archivedAt) throw new HttpError(400, 'Choose an active client.');
      } else {
        // Reuse an exact active name; never create a second client for a normal retry.
        const [existing] = await tx.select().from(clients).where(and(eq(clients.userId, userId), eq(clients.name, input.clientName!)));
        if (existing?.archivedAt) throw new HttpError(400, 'Restore or rename the archived client first.');
        clientId = existing?.id ?? crypto.randomUUID();
        if (!existing) await tx.insert(clients).values({ id: clientId, userId, name: input.clientName! });
      }
      const id = input.requestId;
      const [row] = await tx.insert(invoices).values({ id, userId, clientId, number: `PAY-${id}`, issuedOn: input.paidOn, dueOn: input.paidOn, paidOn: input.paidOn, amountPence: input.amountPence, status: 'paid', notes: input.notes }).returning();
      await recordAudit(tx, { userId, action: 'bulk_update', entity: 'invoice', entityId: id });
      return row;
    });
    return c.json(invoiceSchema.parse(saved), 201);
  });
}
