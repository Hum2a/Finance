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
