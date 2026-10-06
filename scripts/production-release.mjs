import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Older reruns and non-main events must never replace production. */
export function isCurrentProductionCommit({ eventName, ref, commitSha, latestSha }) {
  return ['push', 'workflow_dispatch'].includes(eventName)
    && ref === 'refs/heads/main'
    && /^[a-f0-9]{40}$/.test(commitSha)
    && commitSha === latestSha;
}

/** Report names only, before any production mutation. Existing Worker secrets stay in Cloudflare. */
export function missingProductionSecrets(env) {
  return ['DATABASE_URL', 'CLOUDFLARE_API_TOKEN'].filter((name) => !env[name]?.trim());
}

export async function checkProductionRelease(env, { fetchMain = fetch, writeOutput = appendFileSync } = {}) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY ?? '') || !env.GH_TOKEN || !env.GITHUB_OUTPUT) {
    throw new Error('This release check requires the GitHub Actions repository, token and output file.');
  }
  const response = await fetchMain(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/commits/main`, {
    headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('Could not verify the latest main commit. Production was left unchanged.');
  const latest = await response.json();
  if (!latest || typeof latest.sha !== 'string' || !/^[a-f0-9]{40}$/.test(latest.sha)) {
    throw new Error('GitHub did not return a valid main commit. Production was left unchanged.');
  }
  const current = isCurrentProductionCommit({ eventName: env.GITHUB_EVENT_NAME, ref: env.GITHUB_REF, commitSha: env.GITHUB_SHA, latestSha: latest.sha });
  if (current) {
    const missing = missingProductionSecrets(env);
    if (missing.length) throw new Error(`Missing production GitHub secrets: ${missing.join(', ')}`);
  }
  writeOutput(env.GITHUB_OUTPUT, `current=${current}\n`);
  console.log(current ? 'Releasing the latest main commit to production.' : 'Skipping this run: it is no longer the latest main commit, or is not a production event.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkProductionRelease(process.env).catch(() => {
    // Do not expose provider payloads, request headers or secret values in CI logs.
    console.error('Production release preflight failed. Verify main is readable and DATABASE_URL / CLOUDFLARE_API_TOKEN are configured in the production environment.');
    process.exitCode = 1;
  });
}
