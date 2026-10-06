import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  contextProblems,
  hashSkillFolder,
  mirrorSkills,
  renderIgnores,
  renderInstructions,
  removeStaleInstructions,
  staleInstructionFiles,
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

  it('splits numbered rules once while keeping complete guidance for other agents', () => {
    const content = '# Finance\n\nCanonical guidance.\n\n## 00 - Project\n\nRead all rules.\n\n## 10 - Money and dates\n\n### Pence\n\nKeep money in pence.\n\n## 100 - Audit\n\nNever log secrets.\n';
    const files = renderInstructions(content);
    const byPath = Object.fromEntries(files.map((file) => [file.path, file.contents]));
    const cursorFiles = files.filter((file) => file.path.startsWith('.cursor/rules/'));

    expect(cursorFiles.map((file) => file.path)).toEqual([
      '.cursor/rules/00-project.mdc',
      '.cursor/rules/10-money-and-dates.mdc',
      '.cursor/rules/100-audit.mdc',
    ]);
    for (const file of cursorFiles) {
      expect(file.contents.startsWith('---\n')).toBe(true);
      expect(file.contents).toContain('alwaysApply: true');
      expect(file.contents).toContain('<!-- do not edit — generated from AGENTS.md -->');
    }
    expect(byPath['.cursor/rules/00-project.mdc']).toContain('Canonical guidance.');
    expect(byPath['.cursor/rules/00-project.mdc']).not.toContain('Keep money in pence.');
    expect(byPath['.cursor/rules/10-money-and-dates.mdc']).toContain('### Pence');
    expect(byPath['.cursor/rules/10-money-and-dates.mdc']).not.toContain('Never log secrets.');
    for (const path of ['CLAUDE.md', '.windsurfrules', '.github/copilot-instructions.md']) {
      expect(byPath[path]).toContain(content.trimEnd());
    }
    expect(byPath['.aider.conf.yml']).toContain('read:\n  - AGENTS.md');
  });

  it('supports CRLF source and escapes descriptions without corrupting frontmatter', () => {
    const [file] = renderInstructions('# Finance\r\n\r\n## 00 - Project: "rules"\r\n\r\nInstructions.\r\n');
    expect(file.path).toBe('.cursor/rules/00-project-rules.mdc');
    expect(file.contents).toContain('description: "Finance: Project: \\"rules\\""');
    expect(file.contents).toContain('Instructions.');
  });

  it.each([
    '## Unnumbered\n',
    '## 1000 - Out of range\n',
    '## 000 - Project\n',
    '## 10 - Project\n',
    '## 00 - Project\n\n## 05 - Money\n',
    '## 00 - Project\n\n## 00 - Money\n',
    '## 00 - Project\n\n## 20 - Money\n\n## 10 - Dates\n',
    '## 00 - Project\n\n## Unnumbered\n',
    '## 00 - !!!\n',
  ])('rejects ambiguous or invalid numbering: %s', (content) => {
    expect(() => renderInstructions(content)).toThrow(/AGENTS\.md:/);
  });

  it('detects missing or edited numbered files and invalid canonical headings', () => {
    const root = tempRoot();
    const content = '# Finance\n\n## 00 - Project\n\nRead all rules.\n\n## 10 - Money\n\nKeep pence.\n';
    writeFileSync(join(root, 'AGENTS.md'), content);
    writeFileSync(join(root, 'skills-lock.json'), JSON.stringify({ skills: {} }));
    writeGenerated(root, [...renderInstructions(content), ...renderIgnores()]);
    expect(contextProblems(root)).toEqual([]);

    rmSync(join(root, '.cursor/rules/10-money.mdc'));
    writeFileSync(join(root, '.cursor/rules/00-project.mdc'), 'Edited guidance.\n');
    expect(contextProblems(root)).toEqual([
      'drift in .cursor/rules/00-project.mdc',
      'missing .cursor/rules/10-money.mdc',
    ]);

    writeFileSync(join(root, 'AGENTS.md'), '## 10 - Project\n');
    expect(contextProblems(root)).toEqual([
      'AGENTS.md: rule numbers must start at 00 and increase in multiples of 10',
    ]);
  });

  it('removes obsolete managed rules after renaming while preserving handwritten rules', () => {
    const root = tempRoot();
    const original = '# Finance\n';
    const content = '# Finance\n\n## 00 - Project\n\nGuidance.\n';
    writeFileSync(join(root, 'AGENTS.md'), content);
    writeFileSync(join(root, 'skills-lock.json'), JSON.stringify({ skills: {} }));
    writeGenerated(root, renderInstructions(original));
    writeGenerated(root, renderInstructions('## 00 - Old name\n\nOld guidance.\n'));
    writeFileSync(join(root, '.cursor/rules/custom.mdc'), 'Handwritten rule.\n');
    const files = [...renderInstructions(content), ...renderIgnores()];
    writeGenerated(root, files);

    const stale = ['.cursor/rules/00-old-name.mdc', '.cursor/rules/finance.mdc'];
    expect(staleInstructionFiles(root, files)).toEqual(stale);
    expect(contextProblems(root)).toEqual(stale.map((path) => `stale generated rule ${path}`));
    expect(removeStaleInstructions(root, files)).toEqual(stale);
    expect(existsSync(join(root, '.cursor/rules/finance.mdc'))).toBe(false);
    expect(readFileSync(join(root, '.cursor/rules/custom.mdc'), 'utf8')).toBe('Handwritten rule.\n');
    expect(contextProblems(root)).toEqual([]);
    expect(removeStaleInstructions(root, files)).toEqual([]);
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
    for (const ignore of [gitignore, cursorignore, aiderignore]) expect(ignore).toContain('/imports/private/');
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
