import { describe, expect, it, vi } from 'vitest';
import { checkProductionRelease, isCurrentProductionCommit, missingProductionSecrets } from './production-release.mjs';

const commit = 'a'.repeat(40);
const main = { eventName: 'push', ref: 'refs/heads/main', commitSha: commit, latestSha: commit };

describe('production release preflight', () => {
  it('allows the latest main push and a manual retry of that same commit', () => {
    expect(isCurrentProductionCommit(main)).toBe(true);
    expect(isCurrentProductionCommit({ ...main, eventName: 'workflow_dispatch' })).toBe(true);
  });

  it('rejects older reruns, branches, tags, pull requests and malformed commits', () => {
    expect(isCurrentProductionCommit({ ...main, latestSha: 'b'.repeat(40) })).toBe(false);
    expect(isCurrentProductionCommit({ ...main, ref: 'refs/heads/feature' })).toBe(false);
    expect(isCurrentProductionCommit({ ...main, ref: 'refs/tags/release' })).toBe(false);
    expect(isCurrentProductionCommit({ ...main, eventName: 'pull_request' })).toBe(false);
    expect(isCurrentProductionCommit({ ...main, commitSha: '', latestSha: '' })).toBe(false);
  });

  it('requires migration/deployment credentials without copying mail or auth secrets into CI', () => {
    expect(missingProductionSecrets({})).toEqual(['DATABASE_URL', 'CLOUDFLARE_API_TOKEN']);
    expect(missingProductionSecrets({ DATABASE_URL: 'fixture-connection', CLOUDFLARE_API_TOKEN: ' ' })).toEqual(['CLOUDFLARE_API_TOKEN']);
    expect(missingProductionSecrets({ DATABASE_URL: 'fixture-connection', CLOUDFLARE_API_TOKEN: 'fixture-token' })).toEqual([]);
  });

  const env = { GITHUB_REPOSITORY: 'example/finance', GH_TOKEN: 'fixture-github-token', GITHUB_OUTPUT: 'fixture-output', GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: commit, DATABASE_URL: 'fixture-connection', CLOUDFLARE_API_TOKEN: 'fixture-cloudflare-token' };

  it('enables release only after verifying main and all required credentials', async () => {
    const writeOutput = vi.fn();
    const fetchMain = vi.fn().mockResolvedValue(Response.json({ sha: commit }));
    await checkProductionRelease(env, { fetchMain, writeOutput });
    expect(fetchMain.mock.calls[0]![0]).toBe('https://api.github.com/repos/example/finance/commits/main');
    expect(writeOutput).toHaveBeenCalledWith('fixture-output', 'current=true\n');
  });

  it('skips stale runs even when they no longer have deployment credentials', async () => {
    const writeOutput = vi.fn();
    await checkProductionRelease({ ...env, CLOUDFLARE_API_TOKEN: '' }, { fetchMain: vi.fn().mockResolvedValue(Response.json({ sha: 'b'.repeat(40) })), writeOutput });
    expect(writeOutput).toHaveBeenCalledWith('fixture-output', 'current=false\n');
  });

  it('fails closed on GitHub errors, malformed responses and missing credentials', async () => {
    const writeOutput = vi.fn();
    await expect(checkProductionRelease(env, { fetchMain: vi.fn().mockResolvedValue(new Response('', { status: 403 })), writeOutput })).rejects.toThrow('Could not verify');
    await expect(checkProductionRelease(env, { fetchMain: vi.fn().mockResolvedValue(Response.json({ sha: 'invalid' })), writeOutput })).rejects.toThrow('valid main commit');
    await expect(checkProductionRelease({ ...env, CLOUDFLARE_API_TOKEN: '' }, { fetchMain: vi.fn().mockResolvedValue(Response.json({ sha: commit })), writeOutput })).rejects.toThrow('CLOUDFLARE_API_TOKEN');
    expect(writeOutput).not.toHaveBeenCalled();
  });
});
