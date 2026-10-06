import { useId, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown } from 'lucide-react';
import { AnimatedButton } from '../components/animate-ui/button';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import './pay-disclosure.css';

export function PayDisclosure({ label, children, defaultOpen = false }: { label: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen), id = useId(), reduced = useReducedMotion();
  return <div className="pay-disclosure"><AnimatedButton variant="ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>{label}<motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduced ? 0 : .18 }}><ChevronDown size={15} aria-hidden="true" /></motion.span></AnimatedButton>
    <AnimatePresence initial={false}>{open && <motion.div id={id} className="payroll-disclosure" initial={{ height: reduced ? 'auto' : 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: reduced ? 'auto' : 0, opacity: 0 }} transition={{ duration: reduced ? 0 : .2 }}>{children}</motion.div>}</AnimatePresence>
  </div>;
}
