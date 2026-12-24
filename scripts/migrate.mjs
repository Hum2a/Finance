import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { migrate } from 'drizzle-orm/neon-serverless/migrator';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Production migrations with a real error message. `drizzle-kit migrate`
 * exits 1 without printing the Postgres error, which made a failed deploy
 * undebuggable. Never print the connection string.
 */
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const pool = new Pool({ connectionString: url });
try {
  // DATABASE_URL may carry a role option (the app runs as finance_app);
  // migrations need the session owner's privileges.
  await pool.query('RESET ROLE');
  const who = await pool.query(
    `select current_user as current_user, session_user as session_user,
            has_database_privilege(current_user, current_database(), 'CREATE') as can_create,
            exists(select 1 from information_schema.schemata where schema_name='drizzle') as drizzle_schema,
            exists(select 1 from information_schema.tables where table_schema='drizzle' and table_name='__drizzle_migrations') as migrations_table,
            exists(select 1 from information_schema.tables where table_schema='public' and table_name='credit_balance_snapshots') as snapshots_table`
  );
  console.log('Migration connection:', JSON.stringify(who.rows[0]));
  const db = drizzle(pool);
  await migrate(db, {
    migrationsFolder: join(dirname(fileURLToPath(import.meta.url)), '../packages/db/migrations'),
  });
  console.log('Migrations applied');
} catch (error) {
  const cause = error?.cause ?? error;
  const detail = [cause?.code, error?.message, cause?.message, cause?.detail, cause?.hint]
    .filter(Boolean)
    .join(' | ')
    .replaceAll(url, '[redacted]');
  console.error(`Migration failed: ${detail || 'unknown error'}`);
  process.exitCode = 1;
} finally {
  await pool.end().catch(() => {});
}
