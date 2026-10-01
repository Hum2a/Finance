#!/usr/bin/env node
import { fromRoot } from './lib/paths.mjs';
import { contextProblems } from './lib/agents.mjs';

const problems = contextProblems(fromRoot());
if (problems.length > 0) {
  console.error('agents:check — drift detected. Run `npm run agents:sync` and commit.');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}

console.log('agents:check — agent instructions, ignores, and skills are in sync.');
