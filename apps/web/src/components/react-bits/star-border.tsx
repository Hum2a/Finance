// Adapted from React Bits Star Border (MIT). Decorative border only; runs once.
// https://reactbits.dev/r/StarBorder-TS-CSS.json
import type { ReactNode } from 'react';

export function StarBorder({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`star-border-container ${className}`}>
      <div className="border-gradient-bottom" aria-hidden="true" />
      <div className="border-gradient-top" aria-hidden="true" />
      <div className="inner-content">{children}</div>
    </div>
  );
}
