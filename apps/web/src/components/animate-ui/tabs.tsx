// Radix tabs with the shared Motion indicator, following Animate UI's animated tabs pattern.
// https://animate-ui.com/docs/components/animate/tabs
import * as Tabs from '@radix-ui/react-tabs';
import { motion } from 'motion/react';
import { useId, type ReactNode } from 'react';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
export function AnimatedTabs({
  value,
  onChange,
  items,
  children,
  label = 'Account history views',
}: {
  value: string;
  onChange: (value: string) => void;
  items: readonly { value: string; label: string }[];
  children: ReactNode;
  label?: string;
}) {
  const id = useId();
  const reduced = useReducedMotion();
  return (
    <Tabs.Root value={value} onValueChange={onChange}>
      <Tabs.List className="activity-tabs" aria-label={label}>
        {items.map((item) => (
          <Tabs.Trigger key={item.value} value={item.value} className="activity-tab">
            {value === item.value && (
              <motion.span
                className="activity-tab-active"
                layoutId={id}
                transition={{ duration: reduced ? 0 : 0.18 }}
              />
            )}
            <span>{item.label}</span>
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {children}
    </Tabs.Root>
  );
}
export const TabPanel = Tabs.Content;
