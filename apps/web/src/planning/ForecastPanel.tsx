import {
  FORECAST_HORIZONS,
  formatPence,
  forecastSavings,
  type ForecastResult,
} from '@finance/shared';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import type { Parameters } from './types';

const WIDTH = 640;
const HEIGHT = 220;
const PAD = { left: 76, right: 12, top: 14, bottom: 28 };

export function ForecastPanel({ inputs, loading, failed }: { inputs: Parameters | null; loading: boolean; failed: boolean }) {
  const [months, setMonths] = useState<(typeof FORECAST_HORIZONS)[number]>(12);
  const result = useMemo(() => (inputs ? forecastSavings({ ...inputs, months }) : null), [inputs, months]);
  const end = result?.points.at(-1);

  return (
    <section className="panel forecast-panel" aria-labelledby="forecast-heading" data-testid="forecast">
      <header className="panel-head">
        <h2 id="forecast-heading">Forecast</h2>
        <div className="segmented" role="group" aria-label="Forecast horizon">
          {FORECAST_HORIZONS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={months === value}
              data-testid={`forecast-horizon-${value}`}
              onClick={() => setMonths(value)}
            >
              {value < 12 ? `${value} months` : value === 12 ? '1 year' : '2 years'}
            </button>
          ))}
        </div>
      </header>
      {failed ? (
        <p role="alert" className="hint">
          Could not load rates or activity for the forecast.
        </p>
      ) : null}
      {loading && !result ? <div className="chart-skeleton" aria-label="Loading forecast" /> : null}
      {result && end ? (
        <>
          <div className="forecast-values">
            <div>
              <span>Projected total</span>
              <strong data-testid="forecast-total">
                <MoneyTicker pence={end.totalPence} />
              </strong>
            </div>
            <div>
              <span>From deposits</span>
              <strong>{formatPence(end.depositsPence)}</strong>
            </div>
            <div>
              <span>From interest{end.bonusPence > 0 ? ' and LISA bonus' : ''}</span>
              <strong data-testid="forecast-interest">{formatPence(end.interestPence + end.bonusPence)}</strong>
            </div>
          </div>
          <ForecastChart result={result} />
          <details className="forecast-assumptions" data-testid="forecast-assumptions">
            <summary>
              <Info size={14} aria-hidden="true" /> This is an estimate, not a promise. See the assumptions.
            </summary>
            <ul>
              {result.assumptions.map((line) => (
                <li key={line}>{line}</li>
              ))}
              <li>
                Recurring savings and rollover destinations are set in <Link to="/settings">Settings</Link>.
              </li>
            </ul>
          </details>
        </>
      ) : null}
    </section>
  );
}

function ForecastChart({ result }: { result: ForecastResult }) {
  const reduced = useReducedMotion();
  const points = result.points;
  const base = result.startPence;
  const max = Math.max(base, ...points.map((point) => point.totalPence));
  const min = Math.min(base, ...points.map((point) => point.totalPence));
  const span = max === min ? Math.max(1, Math.abs(max) * 0.05) : max - min;
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (index: number) => PAD.left + (points.length <= 1 ? 0 : (index / (points.length - 1)) * innerW);
  const y = (pence: number) => PAD.top + (1 - (pence - min) / span) * innerH;
  const depositTop = points.map((point) => base + point.depositsPence);
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(point.totalPence)}`).join(' ');
  const band = (upper: number[], lower: number[]) =>
    `${upper.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(value)}`).join(' ')} ${lower
      .map((value, index) => `L${x(lower.length - 1 - index)},${y(lower[lower.length - 1 - index]!)}`)
      .join(' ')} Z`;
  const totals = points.map((point) => point.totalPence);
  const baseLine = points.map(() => base);
  const ticks = [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <figure className="chart" data-testid="forecast-chart">
      <div className="chart-legend">
        <span>
          <i className="swatch" style={{ background: 'var(--primary)' }} /> Projected total
        </span>
        <span>
          <i className="swatch forecast-swatch-deposits" /> Deposits
        </span>
        <span>
          <i className="swatch forecast-swatch-interest" /> Interest
        </span>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Projected savings rising from ${formatPence(base)} to ${formatPence(totals.at(-1) ?? base)}`}
      >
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
        <text x={PAD.left - 8} y={y(max)} textAnchor="end" className="chart-label">
          {formatPence(max)}
        </text>
        <text x={PAD.left - 8} y={y(min)} textAnchor="end" className="chart-label">
          {formatPence(min)}
        </text>
        {ticks.map((index) => (
          <text key={index} x={x(index)} y={HEIGHT - 8} textAnchor="middle" className="chart-label">
            {shortMonth(points[index]!.date)}
          </text>
        ))}
        <path d={band(depositTop, baseLine)} className="forecast-band-deposits" />
        <path d={band(totals, depositTop)} className="forecast-band-interest" />
        <motion.path
          d={line}
          fill="none"
          stroke="var(--primary)"
          strokeWidth={2}
          strokeLinejoin="round"
          initial={reduced ? false : { pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: reduced ? 0 : 0.6, ease: 'easeOut' }}
        />
        {points.map((point, index) => (
          <circle key={point.date} cx={x(index)} cy={y(point.totalPence)} r={8} fill="transparent">
            <title>
              {shortMonth(point.date)}: {formatPence(point.totalPence)} ({formatPence(point.depositsPence)} deposits,{' '}
              {formatPence(point.interestPence + point.bonusPence)} interest)
            </title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}

function shortMonth(date: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
}
