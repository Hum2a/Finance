import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { GENERATED_BANNER, withBanner } from './banner.mjs';
import {
  AIDERIGNORE,
  BANNER,
  CURSORIGNORE_EXTRA,
  CURSORINDEXINGIGNORE,
  GITIGNORE,
} from '../ignore-base.mjs';

/** Agents that do not read the shared `.agents/skills` tree. */
export const SKILL_MIRRORS = ['.claude/skills', '.windsurf/skills'];

export const CANONICAL_SKILLS = '.agents/skills';

const INSTRUCTION_TARGETS = [
  { path: 'CLAUDE.md', format: 'md' },
  { path: '.windsurfrules', format: 'txt' },
  { path: '.github/copilot-instructions.md', format: 'md' },
  { path: '.aider.conf.yml', format: 'aider' },
];

function renderMdc(content, description) {
  return `---
description: ${JSON.stringify(description)}
alwaysApply: true
---

${withBanner(GENERATED_BANNER.agents, content)}`;
}

function renderAider() {
  return `# do not edit — generated from AGENTS.md
read:
  - AGENTS.md
`;
}

function instructionBanner(format) {
  if (format === 'aider') return '';
  return GENERATED_BANNER.agents;
}

export function renderInstructions(agentsContent) {
  const sections = instructionSections(agentsContent);
  const rules = sections.map(({ slug, title, content }) => ({
    path: `.cursor/rules/${slug}.mdc`,
    contents: renderMdc(content, `Finance: ${title}`),
  }));
  const otherAgents = INSTRUCTION_TARGETS.map((target) => {
    const body = target.format === 'aider' ? renderAider() : agentsContent;
    const banner = instructionBanner(target.format);
    return { path: target.path, contents: banner ? withBanner(banner, body) : body };
  });
  return [...rules, ...otherAgents];
}

/** Numbered level-two headings are the rule boundaries; lower headings stay in their rule. */
function instructionSections(content) {
  const headings = [...content.matchAll(/^## (\d{2,3}) - ([^\r\n]+)\r?$/gm)];
  const allHeadings = [...content.matchAll(/^## [^\r\n]+/gm)];
  // Keep compatibility with small unsectioned documents used by other script consumers.
  if (allHeadings.length === 0) {
    return [{ slug: 'finance', title: 'project invariants and conventions', content }];
  }
  if (allHeadings.length !== headings.length) {
    throw new Error('AGENTS.md: every level-two heading must use "## 00 - Title" numbering');
  }
  let previous = -10;
  return headings.map((heading, index) => {
    const number = Number(heading[1]);
    if (
      (index === 0 && number !== 0) ||
      heading[1] !== String(number).padStart(2, '0') ||
      number % 10 !== 0 ||
      number <= previous
    ) {
      throw new Error('AGENTS.md: rule numbers must start at 00 and increase in multiples of 10');
    }
    previous = number;
    const title = heading[2].trim();
    const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!name) throw new Error('AGENTS.md: rule titles must contain letters or numbers');
    const end = headings[index + 1]?.index ?? content.length;
    return {
      slug: `${heading[1]}-${name}`,
      title,
      content: content.slice(index === 0 ? 0 : heading.index, end).trim(),
    };
  });
}

/** Only our banner identifies managed files; unrelated handwritten rules are left alone. */
export function staleInstructionFiles(root, files) {
  const expected = new Set(files.map((file) => file.path));
  const directory = join(root, '.cursor/rules');
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mdc'))
    .map((entry) => `.cursor/rules/${entry.name}`)
    .filter((path) =>
      !expected.has(path) && readFileSync(join(root, path), 'utf8').includes(GENERATED_BANNER.agents)
    )
    .sort();
}

export function removeStaleInstructions(root, files) {
  const stale = staleInstructionFiles(root, files);
  for (const path of stale) rmSync(join(root, path));
  return stale;
}

export function renderIgnores() {
  const targets = [
    { path: '.gitignore', lines: GITIGNORE },
    {
      path: '.cursorignore',
      lines: [...GITIGNORE.filter((line) => !line.startsWith('# Playwright')), '', ...CURSORIGNORE_EXTRA],
    },
    { path: '.cursorindexingignore', lines: CURSORINDEXINGIGNORE },
    { path: '.aiderignore', lines: AIDERIGNORE },
  ];
  return targets.map(({ path, lines }) => ({
    path,
    contents: withBanner(BANNER, lines.join('\n')),
  }));
}

export function writeGenerated(root, files) {
  for (const file of files) {
    const abs = join(root, file.path);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, file.contents, 'utf8');
  }
}

function readLock(root) {
  const lockPath = join(root, 'skills-lock.json');
  if (!existsSync(lockPath)) return null;
  return JSON.parse(readFileSync(lockPath, 'utf8'));
}

function skillNames(lock) {
  return Object.keys(lock?.skills ?? {}).sort();
}

function directoryNames(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function listFiles(dir) {
  if (!existsSync(dir)) return null;
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const nested = listFiles(abs);
      if (nested) files.push(...nested);
      continue;
    }
    if (entry.isFile()) files.push(abs);
  }
  return files.sort();
}

export function treesMatch(left, right) {
  const leftFiles = listFiles(left);
  const rightFiles = listFiles(right);
  if (!leftFiles || !rightFiles || leftFiles.length !== rightFiles.length) return false;
  for (let index = 0; index < leftFiles.length; index += 1) {
    const leftRel = relative(left, leftFiles[index]);
    const rightRel = relative(right, rightFiles[index]);
    if (leftRel !== rightRel) return false;
    if (!readFileSync(leftFiles[index]).equals(readFileSync(rightFiles[index]))) return false;
  }
  return true;
}

/** Same folder hash the skills CLI stores in skills-lock.json. */
export function hashSkillFolder(skillDir) {
  const files = (listFiles(skillDir) ?? [])
    .map((file) => ({
      file,
      relativePath: relative(skillDir, file).replaceAll('\\', '/'),
    }))
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const hash = createHash('sha256');
  for (const { file, relativePath } of files) {
    hash.update(relativePath);
    hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}

export function skillProblems(root) {
  const problems = [];
  const lock = readLock(root);
  const skillsRoot = join(root, CANONICAL_SKILLS);
  if (!lock) return ['skills-lock.json is missing'];

  const expected = skillNames(lock);
  const actual = directoryNames(skillsRoot);
  for (const name of expected) {
    if (!actual.includes(name)) problems.push(`missing skill ${name}`);
    else if (!existsSync(join(skillsRoot, name, 'SKILL.md'))) {
      problems.push(`missing SKILL.md for ${name}`);
    }
  }
  for (const name of actual) {
    if (!expected.includes(name)) problems.push(`skill ${name} is not in skills-lock.json`);
  }

  for (const mirror of SKILL_MIRRORS) {
    const mirrorRoot = join(root, mirror);
    for (const name of expected) {
      if (!treesMatch(join(skillsRoot, name), join(mirrorRoot, name))) {
        problems.push(`${mirror}/${name} does not match ${CANONICAL_SKILLS}/${name}`);
      }
    }
    for (const name of directoryNames(mirrorRoot)) {
      if (!expected.includes(name)) problems.push(`${mirror}/${name} is not in skills-lock.json`);
    }
  }

  return problems;
}

export function contextProblems(root) {
  const problems = [];
  const agentsPath = join(root, 'AGENTS.md');
  if (!existsSync(agentsPath)) return ['AGENTS.md is missing'];

  const agentsContent = readFileSync(agentsPath, 'utf8');
  let instructions;
  try {
    instructions = renderInstructions(agentsContent);
  } catch (error) {
    return [error.message];
  }
  problems.push(...staleInstructionFiles(root, instructions).map((path) => `stale generated rule ${path}`));
  for (const file of [...instructions, ...renderIgnores()]) {
    const abs = join(root, file.path);
    if (!existsSync(abs)) {
      problems.push(`missing ${file.path}`);
      continue;
    }
    if (readFileSync(abs, 'utf8') !== file.contents) problems.push(`drift in ${file.path}`);
  }
  problems.push(...skillProblems(root));
  return problems;
}

export function missingLockedSkills(root) {
  const lock = readLock(root);
  if (!lock) return [];
  const skillsRoot = join(root, CANONICAL_SKILLS);
  return skillNames(lock).filter((name) => !existsSync(join(skillsRoot, name, 'SKILL.md')));
}

export function restoreSkills(root) {
  execSync('npx -y skills experimental_install', { cwd: root, stdio: 'inherit' });
}

export function mirrorSkills(root) {
  const skillsRoot = join(root, CANONICAL_SKILLS);
  const names = directoryNames(skillsRoot);
  const written = [];
  for (const mirror of SKILL_MIRRORS) {
    const mirrorRoot = join(root, mirror);
    mkdirSync(mirrorRoot, { recursive: true });
    for (const extra of directoryNames(mirrorRoot)) {
      if (!names.includes(extra)) rmSync(join(mirrorRoot, extra), { recursive: true, force: true });
    }
    for (const name of names) {
      const dest = join(mirrorRoot, name);
      rmSync(dest, { recursive: true, force: true });
      cpSync(join(skillsRoot, name), dest, { recursive: true });
      written.push(`${mirror}/${name}`);
    }
  }
  return written;
}
