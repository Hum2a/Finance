// Adapted from Animate UI Radix Popover (MIT): https://animate-ui.com/r/primitives-radix-popover.json
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { motion } from 'motion/react';
import type { ComponentProps, ReactNode } from 'react';
import { useReducedMotion } from '../../hooks/use-reduced-motion';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export function PopoverContent({
  children,
  className,
  label,
  onOpenAutoFocus,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
  onOpenAutoFocus?: ComponentProps<typeof PopoverPrimitive.Content>['onOpenAutoFocus'];
}) {
  const reduced = useReducedMotion();
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        asChild
        align="start"
        sideOffset={8}
        collisionPadding={12}
        {...(label ? { 'aria-label': label } : {})}
        {...(onOpenAutoFocus ? { onOpenAutoFocus } : {})}
      >
        <motion.div
          className={className}
          initial={reduced ? false : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduced ? 0 : 0.16 }}
        >
          {children}
        </motion.div>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}
