// Adapted from Magic UI Number Ticker (MIT), with integer-pence formatting and reduced motion.
// https://magicui.design/r/number-ticker.json
import { useEffect, useRef } from 'react';
import { useMotionValue, useSpring } from 'motion/react';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { formatBps, formatPence } from '@finance/shared';

export function MoneyTicker({ pence }: { pence: number | null }) {
  return <IntegerTicker value={pence} format={formatPence} />;
}

/** Basis points shown as a percentage. Each frame rounds to a whole basis point. */
export function RateTicker({ bps }: { bps: number | null }) {
  return <IntegerTicker value={bps} format={formatBps} />;
}

const formatCount = (value: number) => String(value);
export function NumberTicker({ value }: { value: number }) {
  return <IntegerTicker value={value} format={formatCount} />;
}

function IntegerTicker({ value: target, format }: { value: number | null; format: (value: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const value = useMotionValue(target ?? 0);
  const spring = useSpring(value, { damping: 60, stiffness: 180 });
  const reduced = useReducedMotion();
  useEffect(() => {
    value.set(target ?? 0);
  }, [value, target]);
  useEffect(() => {
    if (reduced || target == null) {
      if (ref.current) ref.current.textContent = target == null ? '—' : format(target);
      return;
    }
    return spring.on('change', (latest) => {
      if (ref.current) ref.current.textContent = format(Math.round(latest));
    });
  }, [spring, reduced, target, format]);
  const text = target == null ? '—' : format(target);
  return (
    <span aria-label={text}>
      <span ref={ref} aria-hidden="true">
        {text}
      </span>
    </span>
  );
}
