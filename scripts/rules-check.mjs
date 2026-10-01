#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fromRoot } from './lib/paths.mjs';

const files = [
  '.cursor/rules/finance.mdc',
  'CLAUDE.md',
  '.windsurfrules',
  '.github/copilot-instructions.md',
  '.aider.conf.yml',
];

const missing = files.filter((f) => !existsSync(fromRoot(f)));
if (missing.length > 0) {
  console.error('rules:check — generated files missing. Run `npm run rules:sync`.');
  for (const f of missing) console.error(`  missing: ${f}`);
  process.exit(1);
}

const before = new Map();
for (const f of files) {
  before.set(f, readFileSync(fromRoot(f), 'utf8'));
}

execSync('node scripts/rules-sync.mjs', { stdio: 'pipe', cwd: fromRoot() });

let drift = false;
for (const f of files) {
  const after = readFileSync(fromRoot(f), 'utf8');
  if (before.get(f) !== after) {
    console.error(`rules:check — drift detected in ${f}. Run \`npm run rules:sync\` and commit.`);
    drift = true;
  }
}

if (drift) {
  for (const [f, content] of before) {
    writeFileSync(fromRoot(f), content, 'utf8');
  }
  process.exit(1);
}

console.log('rules:check — all agent files in sync with AGENTS.md.');
