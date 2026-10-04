import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from './ui/button';
import { UPDATE_EVENT, applyUpdate } from '../sw/register';
import { useReducedMotion } from '../hooks/use-reduced-motion';

/** "Update available – reload" when a new service worker is waiting. */
export function UpdateToast() {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const listener = (event: Event) => setRegistration((event as CustomEvent<ServiceWorkerRegistration>).detail);
    window.addEventListener(UPDATE_EVENT, listener);
    return () => window.removeEventListener(UPDATE_EVENT, listener);
  }, []);
  return (
    <AnimatePresence>
      {registration ? (
        <motion.div
          className="update-toast"
          role="status"
          data-testid="update-toast"
          initial={reduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
        >
          <span>Update available</span>
          <Button size="sm" onClick={() => applyUpdate(registration)}>
            <RefreshCw size={14} /> Reload
          </Button>
          <Button variant="ghost" size="icon" aria-label="Dismiss update notice" onClick={() => setRegistration(null)}>
            <X size={14} />
          </Button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
