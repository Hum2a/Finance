import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  contextProblems,
  hashSkillFolder,
  mirrorSkills,
  renderIgnores,
  renderInstructions,
  writeGenerated,
} from './lib/agents.mjs';

const roots: string[] = [];

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'finance-agents-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('agent context', () => {
  it('renders instruction files from AGENTS.md', () => {
    const files = renderInstructions('# Finance\n\nKeep money in pence.\n');
    const byPath = Object.fromEntries(files.map((file) => [file.path, file.contents]));

    expect(byPath['CLAUDE.md']).toContain('<!-- do not edit — generated from AGENTS.md -->');
    expect(byPath['CLAUDE.md']).toContain('Keep money in pence.');
    expect(byPath['.cursor/rules/finance.mdc']).toContain('alwaysApply: true');
    expect(byPath['.aider.conf.yml']).toContain('read:\n  - AGENTS.md');
    expect(byPath['.windsurfrules']).toContain('Keep money in pence.');
    expect(byPath['.github/copilot-instructions.md']).toContain('Keep money in pence.');
  });

  it('renders ignore files from the shared patterns', () => {
    const files = renderIgnores();
    const gitignore = files.find((file) => file.path === '.gitignore')?.contents ?? '';
    const cursorignore = files.find((file) => file.path === '.cursorignore')?.contents ?? '';
    const aiderignore = files.find((file) => file.path === '.aiderignore')?.contents ?? '';

    expect(gitignore.startsWith('# do not edit — generated from scripts/ignore-base.mjs')).toBe(true);
    expect(gitignore).toContain('.neon');
    expect(cursorignore).toContain('.neon');
    expect(cursorignore).not.toContain('# Playwright');
    expect(aiderignore).toContain('.neon');
  });

  it('copies canonical skills into agent directories and drops stale copies', () => {
    const root = tempRoot();
    const skill = join(root, '.agents', 'skills', 'neon');
    mkdirSync(join(skill, 'references'), { recursive: true });
    writeFileSync(join(skill, 'SKILL.md'), '# neon\n');
    writeFileSync(join(skill, 'references', 'auth.md'), 'auth\n');
    mkdirSync(join(root, '.claude', 'skills', 'stale'), { recursive: true });
    writeFileSync(join(root, '.claude', 'skills', 'stale', 'SKILL.md'), 'old\n');
    writeFileSync(
      join(root, 'skills-lock.json'),
      JSON.stringify({ version: 1, skills: { neon: { computedHash: hashSkillFolder(skill) } } }),
    );
    writeFileSync(join(root, 'AGENTS.md'), '# Finance\n');
    writeGenerated(root, [...renderInstructions('# Finance\n'), ...renderIgnores()]);

    expect(mirrorSkills(root)).toEqual(['.claude/skills/neon', '.windsurf/skills/neon']);
    expect(readFileSync(join(root, '.windsurf', 'skills', 'neon', 'references', 'auth.md'), 'utf8')).toBe(
      'auth\n',
    );
    expect(contextProblems(root)).toEqual([]);
  });

  it('requires skills-lock.json', () => {
    const root = tempRoot();
    writeFileSync(join(root, 'AGENTS.md'), '# Finance\n');
    writeGenerated(root, [...renderInstructions('# Finance\n'), ...renderIgnores()]);

    expect(contextProblems(root)).toEqual(['skills-lock.json is missing']);
  });

  it('reports a mirror that does not match the canonical skill', () => {
    const root = tempRoot();
    mkdirSync(join(root, '.agents', 'skills', 'neon'), { recursive: true });
    writeFileSync(join(root, '.agents', 'skills', 'neon', 'SKILL.md'), '# neon\n');
    writeFileSync(join(root, 'skills-lock.json'), JSON.stringify({ version: 1, skills: { neon: {} } }));
    writeFileSync(join(root, 'AGENTS.md'), '# Finance\n');
    writeGenerated(root, [...renderInstructions('# Finance\n'), ...renderIgnores()]);
    mirrorSkills(root);
    writeFileSync(join(root, '.claude', 'skills', 'neon', 'SKILL.md'), '# edited\n');

    expect(contextProblems(root)).toContain('.claude/skills/neon does not match .agents/skills/neon');
  });
});
