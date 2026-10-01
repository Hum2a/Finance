import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cloudflareHeadersFile } from '@finance/shared';

describe('Pages _headers', () => {
  it('matches the shared security header set', () => {
    const path = join(dirname(fileURLToPath(import.meta.url)), '../public/_headers');
    const file = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    expect(file).toBe(cloudflareHeadersFile());
  });
});
