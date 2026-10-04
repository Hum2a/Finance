import { formatPence, type CarriedBalancePoint } from '@finance/shared';
import { motion } from 'motion/react';
import { useReducedMotion } from '../hooks/use-reduced-motion';

export type ChartSeries = {
  id: string;
  label: string;
  colour: string;
  points: readonly CarriedBalancePoint[];
};

const WIDTH = 640;
const HEIGHT = 200;
const PAD = { left: 76, right: 12, top: 12, bottom: 28 };

export function SavingsChart({
  series,
  label = 'Net savings over time',
  testId = 'savings-chart',
}: {
  series: readonly ChartSeries[];
  label?: string;
  testId?: string;
}) {
  const reduced = useReducedMotion();
  const dates = series[0]?.points ?? [];
  const values = series.flatMap((item) =>
    item.points.flatMap((point) => (point.balancePence == null ? [] : [point.balancePence])),
  );
  if (dates.length === 0 || values.length === 0) {
    return <p className="hint">No balance history in this range.</p>;
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max === min ? 1 : max - min;
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const xAt = (index: number) =>
    PAD.left + (dates.length <= 1 ? innerW / 2 : (index / (dates.length - 1)) * innerW);
  const yAt = (pence: number) => PAD.top + (1 - (pence - min) / span) * innerH;
  const ticks = [0, Math.floor((dates.length - 1) / 2), dates.length - 1];

  return (
    <figure className="chart" data-testid={testId}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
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
        <text x={PAD.left - 8} y={yAt(max)} textAnchor="end" className="chart-label">
          {formatPence(max)}
        </text>
        <text x={PAD.left - 8} y={yAt(min)} textAnchor="end" className="chart-label">
          {formatPence(min)}
        </text>
        {ticks.map((index) => {
          const date = dates[index]?.date;
          if (!date) return null;
          return (
            <text
              key={date}
              x={xAt(index)}
              y={HEIGHT - 8}
              textAnchor="middle"
              className="chart-label"
            >
              {shortDate(date)}
            </text>
          );
        })}
        {series.map((item) =>
          segments(item.points, xAt, yAt).map((segment, index) =>
            segment.count === 1 ? (
              <circle
                key={`${item.id}-${index}`}
                cx={segment.x}
                cy={segment.y}
                r={3}
                fill={item.colour}
              />
            ) : (
              <motion.polyline
                key={`${item.id}-${index}`}
                points={segment.points}
                fill="none"
                stroke={item.colour}
                strokeWidth={item.id === 'total' ? 2 : 1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduced ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.65 }}
              />
            ),
          ),
        )}
      </svg>
      <figcaption>
        {series.map((item) => (
          <span key={item.id}>
            <i className="swatch" style={{ background: item.colour }} />
            {item.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

function segments(
  points: readonly CarriedBalancePoint[],
  xAt: (index: number) => number,
  yAt: (pence: number) => number,
): { points: string; count: number; x: number; y: number }[] {
  const paths: { points: string; count: number; x: number; y: number }[] = [];
  let current: string[] = [];
  let last = { x: 0, y: 0 };
  const flush = () => {
    if (current.length === 0) return;
    const end = current[current.length - 1] ?? '0,0';
    const [x, y] = end.split(',');
    paths.push({
      points: current.join(' '),
      count: current.length,
      x: Number(x),
      y: Number(y),
    });
    current = [];
  };
  points.forEach((point, index) => {
    if (point.balancePence == null) {
      flush();
      return;
    }
    last = { x: xAt(index), y: yAt(point.balancePence) };
    current.push(`${last.x.toFixed(1)},${last.y.toFixed(1)}`);
  });
  flush();
  return paths;
}

function shortDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}
