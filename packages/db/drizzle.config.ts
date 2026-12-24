import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'drizzle-kit';

const dir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  schema: [
    join(dir, 'src/schema/bills.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/income.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/auth.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/savings.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/audit.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/credit.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/notifications.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/reference.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/planning.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/spending.ts'),
    join(dir, 'src/schema/api-tokens.ts').replaceAll('\\', '/'),
  ],
  out: relative(process.cwd(), join(dir, 'migrations')).replaceAll('\\', '/'),
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/finance',
  },
});
