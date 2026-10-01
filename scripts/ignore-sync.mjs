#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fromRoot } from './lib/paths.mjs';
import { withBanner } from './lib/banner.mjs';
import {
  BANNER,
  GITIGNORE,
  CURSORIGNORE_EXTRA,
  CURSORINDEXINGIGNORE,
  AIDERIGNORE,
} from './ignore-base.mjs';

const targets = [
  { path: fromRoot('.gitignore'), lines: GITIGNORE },
  {
    path: fromRoot('.cursorignore'),
    lines: [...GITIGNORE.filter((l) => !l.startsWith('# Playwright')), '', ...CURSORIGNORE_EXTRA],
  },
  { path: fromRoot('.cursorindexingignore'), lines: CURSORINDEXINGIGNORE },
  { path: fromRoot('.aiderignore'), lines: AIDERIGNORE },
];

function rel(path) {
  return relative(fromRoot(), path).replaceAll('\\', '/');
}

for (const { path, lines } of targets) {
  const body = lines.join('\n');
  writeFileSync(path, withBanner(BANNER, body), 'utf8');
  console.log(`ignore:sync — wrote ${rel(path)}`);
}

console.log('ignore:sync — done.');
