import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'drizzle-kit';

const dir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  schema: [
    join(dir, 'src/schema/auth.ts'),
    join(dir, 'src/schema/savings.ts'),
    join(dir, 'src/schema/audit.ts'),
  ],
  out: join(dir, 'migrations'),
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/finance',
  },
});
