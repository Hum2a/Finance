import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = dirname(fileURLToPath(import.meta.url));
export const root = join(scriptsDir, '..', '..');

export function fromRoot(...segments) {
  return join(root, ...segments);
}
