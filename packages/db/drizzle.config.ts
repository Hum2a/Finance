import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'drizzle-kit';

const dir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  schema: [
    join(dir, 'src/schema/auth.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/savings.ts').replaceAll('\\', '/'),
    join(dir, 'src/schema/audit.ts').replaceAll('\\', '/'),
  ],
  out: relative(process.cwd(), join(dir, 'migrations')).replaceAll('\\', '/'),
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgresql://localhost:5432/finance',
  },
});
