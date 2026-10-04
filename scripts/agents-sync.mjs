#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fromRoot } from './lib/paths.mjs';
import {
  mirrorSkills,
  missingLockedSkills,
  renderIgnores,
  renderInstructions,
  removeStaleInstructions,
  restoreSkills,
  writeGenerated,
} from './lib/agents.mjs';

const root = fromRoot();
const agentsContent = readFileSync(fromRoot('AGENTS.md'), 'utf8');
const files = [...renderInstructions(agentsContent), ...renderIgnores()];
writeGenerated(root, files);
for (const path of removeStaleInstructions(root, files)) console.log(`agents:sync — removed stale ${path}`);
for (const file of files) console.log(`agents:sync — wrote ${file.path}`);

const missing = missingLockedSkills(root);
if (missing.length > 0) {
  console.log(`agents:sync — restoring ${missing.join(', ')} from skills-lock.json`);
  restoreSkills(root);
  const stillMissing = missingLockedSkills(root);
  if (stillMissing.length > 0) {
    console.error(`agents:sync — still missing ${stillMissing.join(', ')}`);
    process.exit(1);
  }
} else {
  console.log('agents:sync — skills match skills-lock.json');
}

for (const path of mirrorSkills(root)) console.log(`agents:sync — copied ${path}`);
console.log('agents:sync — done.');
