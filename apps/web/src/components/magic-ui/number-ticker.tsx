// Adapted from Magic UI Number Ticker (MIT), with integer-pence formatting and reduced motion.
// https://magicui.design/r/number-ticker.json
import { useEffect, useRef } from 'react';
import { useMotionValue, useSpring } from 'motion/react';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { formatPence } from '@finance/shared';

export function MoneyTicker({ pence }: { pence: number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const value = useMotionValue(pence ?? 0);
  const spring = useSpring(value, { damping: 60, stiffness: 180 });
  const reduced = useReducedMotion();
  useEffect(() => {
    value.set(pence ?? 0);
  }, [value, pence]);
  useEffect(() => {
    if (reduced || pence == null) {
      if (ref.current) ref.current.textContent = pence == null ? '—' : formatPence(pence);
      return;
    }
    return spring.on('change', (latest) => {
      if (ref.current) ref.current.textContent = formatPence(Math.round(latest));
    });
  }, [spring, reduced, pence]);
  const text = pence == null ? '—' : formatPence(pence);
  return (
    <span aria-label={text}>
      <span ref={ref} aria-hidden="true">
        {text}
      </span>
    </span>
  );
}
