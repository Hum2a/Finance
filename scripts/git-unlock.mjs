// Removes a stale .git/index.lock left behind by a crashed or interrupted git process.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const gitDir = execFileSync('git', ['rev-parse', '--git-dir'], { encoding: 'utf8' }).trim();
const lock = resolve(gitDir, 'index.lock');

if (existsSync(lock)) {
  rmSync(lock, { force: true });
  console.log(`Removed ${lock}`);
} else {
  console.log('No git lock file found.');
}
