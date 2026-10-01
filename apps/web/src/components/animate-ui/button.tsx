// Adapted from Animate UI's button primitive (MIT): https://animate-ui.com/r/primitives-buttons-button.json
import { motion, type HTMLMotionProps } from 'motion/react';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import type { VariantProps } from 'class-variance-authority';
import { buttonVariants } from '../ui/button';
import { cn } from '../../lib/utils';

export function AnimatedButton({
  className,
  variant,
  size,
  ...props
}: HTMLMotionProps<'button'> & VariantProps<typeof buttonVariants>) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      whileHover={{ scale: reduced ? 1 : 1.02 }}
      whileTap={{ scale: reduced ? 1 : 0.97 }}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}
