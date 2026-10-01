import { readFileSync } from 'node:fs';
/** The local test database runs the same ordered migrations as production. */
export function migrationSql() {
  const directory = new URL('../packages/db/migrations/', import.meta.url);
  const journal = JSON.parse(readFileSync(new URL('meta/_journal.json', directory), 'utf8'));
  return journal.entries
    .map(({ tag }) =>
      readFileSync(new URL(`${tag}.sql`, directory), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    )
    .join('\n');
}
