import { afterEach, expect, it, vi } from 'vitest';
import { reducedMotionSnapshot, subscribeReducedMotion } from './use-reduced-motion';

afterEach(() => vi.unstubAllGlobals());

it('observes preference changes and removes the listener when no longer used', () => {
  const events = new EventTarget();
  let matches = false;
  vi.stubGlobal('window', {
    matchMedia: (query: string) => {
      expect(query).toBe('(prefers-reduced-motion: reduce)');
      return {
        get matches() {
          return matches;
        },
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
      };
    },
  });
  const updates: boolean[] = [];
  const unsubscribe = subscribeReducedMotion(() => updates.push(reducedMotionSnapshot()));
  expect(reducedMotionSnapshot()).toBe(false);
  matches = true;
  events.dispatchEvent(new Event('change'));
  matches = false;
  events.dispatchEvent(new Event('change'));
  expect(updates).toEqual([true, false]);
  unsubscribe();
  matches = true;
  events.dispatchEvent(new Event('change'));
  expect(updates).toEqual([true, false]);
});
