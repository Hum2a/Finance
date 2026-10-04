import { formatPence, type InterestProviderMonth } from '@finance/shared';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useReducedMotion } from '../hooks/use-reduced-motion';

const WIDTH = 640;
const HEIGHT = 220;
const PAD = { left: 64, right: 8, top: 12, bottom: 28 };
const FALLBACK = '#64748b';

type Hover = { month: string; providerName: string; pence: number; x: number; y: number };

/** Interest logged per month, stacked by provider. Provider colours follow the provider everywhere. */
export function InterestChart({ months }: { months: readonly { month: string; providers: InterestProviderMonth['providers'] }[] }) {
  const reduced = useReducedMotion();
  const [hover, setHover] = useState<Hover | null>(null);
  const totals = months.map((month) => month.providers.reduce((sum, row) => sum + Math.max(0, row.actualPence), 0));
  const max = Math.max(0, ...totals);
  if (max === 0) return <p className="hint">No interest logged in the last 12 months.</p>;

  const providers = new Map<string, { name: string; colour: string }>();
  for (const month of months)
    for (const row of month.providers)
      if (!providers.has(row.providerId)) providers.set(row.providerId, { name: row.providerName, colour: row.colour ?? FALLBACK });

  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const slot = innerW / months.length;
  const barW = Math.min(28, slot * 0.6);
  const yFor = (pence: number) => (pence / max) * innerH;

  return (
    <figure className="chart interest-chart" data-testid="interest-chart">
      <div className="chart-legend" aria-hidden="true">
        {[...providers.values()].map((provider) => (
          <span key={provider.name}>
            <i className="swatch" style={{ background: provider.colour }} />
            {provider.name}
          </span>
        ))}
      </div>
      <div className="interest-chart-plot">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Interest logged each month by provider. The table below lists the figures.">
          {[0, 1, 2, 3].map((tick) => (
            <line
              key={tick}
              x1={PAD.left}
              x2={WIDTH - PAD.right}
              y1={PAD.top + (tick * innerH) / 3}
              y2={PAD.top + (tick * innerH) / 3}
              className="chart-gridline"
            />
          ))}
          <text x={PAD.left - 8} y={PAD.top + 4} textAnchor="end" className="chart-label">
            {formatPence(max)}
          </text>
          <text x={PAD.left - 8} y={PAD.top + innerH} textAnchor="end" className="chart-label">
            £0
          </text>
          {months.map((month, index) => {
            const x = PAD.left + index * slot + (slot - barW) / 2;
            let base = PAD.top + innerH;
            const segments = month.providers.filter((row) => row.actualPence > 0);
            return (
              <g key={month.month}>
                {segments.map((row, segmentIndex) => {
                  const height = yFor(row.actualPence);
                  // A 2px surface gap between stacked segments; the top segment gets the rounded end.
                  const gap = segmentIndex === 0 ? 0 : 2;
                  base -= height;
                  const y = base;
                  const top = segmentIndex === segments.length - 1;
                  return (
                    <motion.rect
                      key={row.providerId}
                      x={x}
                      width={barW}
                      y={y}
                      height={Math.max(1, height - gap)}
                      rx={top ? 4 : 0}
                      fill={row.colour ?? FALLBACK}
                      initial={reduced ? false : { opacity: 0 }}
                      animate={{ opacity: hover && hover.month !== month.month ? 0.45 : 1 }}
                      transition={{ duration: reduced ? 0 : 0.2 }}
                      onPointerEnter={() =>
                        setHover({ month: month.month, providerName: row.providerName, pence: row.actualPence, x: x + barW / 2, y })
                      }
                      onPointerLeave={() => setHover(null)}
                    >
                      <title>
                        {monthLabel(month.month)} · {row.providerName} {formatPence(row.actualPence)}
                      </title>
                    </motion.rect>
                  );
                })}
                <text x={x + barW / 2} y={HEIGHT - 8} textAnchor="middle" className="chart-label">
                  {monthLabel(month.month, true)}
                </text>
              </g>
            );
          })}
        </svg>
        {hover ? (
          <div
            className="chart-tooltip"
            role="status"
            style={{ left: `${(hover.x / WIDTH) * 100}%`, top: `${(hover.y / HEIGHT) * 100}%` }}
          >
            <strong>{hover.providerName}</strong>
            <span>
              {monthLabel(hover.month)} · {formatPence(hover.pence)}
            </span>
          </div>
        ) : null}
      </div>
    </figure>
  );
}

export function monthLabel(month: string, short = false): string {
  const date = new Date(`${month}-01T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    ...(short ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(date);
}
