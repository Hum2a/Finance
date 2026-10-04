import {
  FSCS_NOTES,
  FSCS_SOURCE_URL,
  formatPence,
  fscsExposure,
  fscsLimitOn,
  type AccountOverviewRow,
} from '@finance/shared';
import { motion } from 'motion/react';
import { AlertOctagon, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';

export function exposureFor(rows: readonly AccountOverviewRow[], asOf: string) {
  const providers = new Map(rows.map((row) => [row.provider.id, row.provider]));
  return fscsExposure(
    rows.map((row) => ({
      providerId: row.provider.id,
      type: row.account.type,
      isaType: row.account.isaType,
      status: row.account.status,
      balancePence: row.latestBalancePence,
    })),
    [...providers.values()].map((provider) => ({
      id: provider.id,
      name: provider.name,
      licenceGroup: provider.licenceGroup,
    })),
    fscsLimitOn(asOf),
  );
}

const STATE = {
  ok: { icon: ShieldCheck, label: 'Within the limit' },
  amber: { icon: AlertTriangle, label: 'Over 80% of the limit' },
  red: { icon: AlertOctagon, label: 'Over the limit' },
} as const;

export function DepositProtection({ rows, asOf }: { rows: readonly AccountOverviewRow[]; asOf: string | undefined }) {
  if (!asOf) return null;
  const exposure = exposureFor(rows, asOf);
  return (
    <section className="panel" aria-labelledby="fscs-heading" data-testid="deposit-protection">
      <header className="panel-head">
        <h2 id="fscs-heading">Deposit protection</h2>
        <Link to="/settings#licences" className="hint">
          Banking licences
        </Link>
      </header>
      <p className="hint">
        FSCS protects {formatPence(exposure.limitPence)} per banking licence.{' '}
        <a href={FSCS_SOURCE_URL} target="_blank" rel="noreferrer">
          Source
        </a>
      </p>
      {exposure.groups.length === 0 ? (
        <p className="hint">No cash balances yet.</p>
      ) : (
        <ul className="plain fscs-list">
          {exposure.groups.map((group, index) => {
            const state = STATE[group.state];
            return (
              <li key={group.key} data-testid="fscs-group" data-state={group.state}>
                <span>
                  <state.icon size={14} className={`fscs-icon fscs-${group.state}`} aria-label={state.label} />
                  {group.label}
                  {group.providers.length > 1 ? (
                    <span className="hint"> · {group.providers.map((row) => row.name).join(', ')}</span>
                  ) : null}
                  <strong>{formatPence(group.depositPence)}</strong>
                </span>
                <div className="bar">
                  <motion.span
                    className={`fscs-fill fscs-${group.state}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(100, group.usedBps / 100)}%` }}
                    transition={{ delay: index * 0.04 }}
                  />
                </div>
                {group.overPence > 0 ? (
                  <span className="warn fscs-over">{formatPence(group.overPence)} over the limit</span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <details className="forecast-assumptions">
        <summary>What this leaves out</summary>
        <ul>
          {FSCS_NOTES.map((note) => (
            <li key={note}>{note}</li>
          ))}
          {exposure.excludedInvestmentPence > 0 ? (
            <li>{formatPence(exposure.excludedInvestmentPence)} in investments is not counted.</li>
          ) : null}
        </ul>
      </details>
    </section>
  );
}
