// Adapted from React Bits Code Slots (https://reactbits.dev/micro/code-slots).
// A hidden input owns focus, paste, and email-code autofill. Each digit lands on its own spring.
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Check } from 'lucide-react';
import {
  animate,
  motion,
  motionValue,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from 'motion/react';
import './code-slots.css';

const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const WASH_IN = 0.3;
const WASH_OUT = 0.2;
const SINK_DELAY = 0.06;
const SINK_STEP = 0.03;
const CHECK_DELAY = 0.28;
const CHECK_RISE = 8;
const SINK_FADE = 0.6;

export type CodeSlotsStatus = 'idle' | 'error' | 'success';

export function CodeSlots({
  length = 6,
  value,
  defaultValue = '',
  onChange,
  onComplete,
  status = 'idle',
  mask = false,
  caret = true,
  disabled = false,
  autoFocus = false,
  slotSize = 44,
  gap = 8,
  radius = 12,
  bounce = 0.2,
  settle = 0.3,
  rise = 8,
  cascade = 20,
  id,
  testId,
  className = '',
}: {
  length?: number;
  value?: string;
  defaultValue?: string;
  onChange?: (code: string) => void;
  onComplete?: (code: string) => void;
  status?: CodeSlotsStatus;
  mask?: boolean;
  caret?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  slotSize?: number;
  gap?: number;
  radius?: number;
  bounce?: number;
  settle?: number;
  rise?: number;
  cascade?: number;
  id?: string;
  testId?: string;
  className?: string;
}) {
  const uid = useId();
  const reduce = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(() => toSlots(value ?? defaultValue, length));
  const [active, setActive] = useState(() => firstEmpty(slots));
  const [focused, setFocused] = useState(false);
  const [veiled, setVeiled] = useState(status === 'success');
  const activeMv = useMotionValue(active);
  const openMv = useMotionValue(status === 'success' ? 1 : 0);
  const checkMv = useMotionValue(status === 'success' ? 1 : 0);
  const glide = useRef(new Set<number>());
  const target = useRef<number[]>([]);
  const draining = useRef(false);
  const drainTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const statusRef = useRef(status);
  const emitted = useRef(digitsOf(value ?? defaultValue).slice(0, length));
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const live = useRef({ settle, bounce, cascade, reduce });
  live.current = { settle, bounce, cascade, reduce };

  const springs = useMemo(
    () => ({
      mvs: Array.from({ length }, (_, index) => motionValue(slotsRef.current[index] ? 1 : 0)),
      drops: Array.from({ length }, () => motionValue(statusRef.current === 'success' ? 1 : 0)),
    }),
    [length],
  );
  const { mvs, drops } = springs;
  const pitch = slotSize + gap;
  const height = Math.round(slotSize * 1.18);
  const washRadius = Math.min(radius, slotSize / 2);

  const drive = useCallback(
    (index: number, to: number, delayMs = 0) => {
      const mv = mvs[index];
      if (!mv) return;
      target.current[index] = to;
      if (live.current.reduce) {
        mv.jump(to);
        return;
      }
      animate(mv, to, {
        type: 'spring',
        duration: live.current.settle,
        bounce: live.current.bounce,
        delay: delayMs / 1000,
      });
    },
    [mvs],
  );
  const land = useCallback(
    (index: number, delayMs = 0) => {
      const mv = mvs[index];
      if (!mv) return;
      if (mv.get() > 0) mv.jump(0);
      drive(index, 1, delayMs);
    },
    [mvs, drive],
  );
  const moveActive = useCallback(
    (next: number, crossed: number[]) => {
      crossed.forEach((index) => glide.current.add(index));
      activeMv.jump(next);
      setActive(next);
    },
    [activeMv],
  );
  const jumpActive = useCallback(
    (next: number) => {
      glide.current.clear();
      activeMv.jump(next);
      setActive(next);
    },
    [activeMv],
  );

  const caretX = useTransform(() => {
    const current = activeMv.get();
    let x = current * pitch;
    for (let index = 0; index < mvs.length; index += 1) {
      const mv = mvs[index];
      if (!mv) continue;
      const amount = clamp(mv.get());
      if (!glide.current.has(index)) continue;
      const destination = target.current[index];
      if (destination === undefined || amount === clamp(destination)) {
        glide.current.delete(index);
        continue;
      }
      x += index < current ? -(1 - amount) * pitch : amount * pitch;
    }
    return Math.min(Math.max(x, 0), (mvs.length - 1) * pitch);
  });
  const caretTransform = useTransform(caretX, (x) => `translateX(${x}px)`);
  const washClip = useTransform(
    openMv,
    (amount) => `inset(0 ${(1 - clamp(amount)) * 50}% round ${washRadius}px)`,
  );
  const checkTransform = useTransform(
    checkMv,
    (amount) => `translateY(${(1 - amount) * CHECK_RISE}px) scale(${0.85 + 0.15 * Math.max(amount, 0)})`,
  );
  const checkOpacity = useTransform(checkMv, clamp);

  const commit = useCallback(
    (next: string[]) => {
      const previous = slotsRef.current;
      slotsRef.current = next;
      setSlots(next);
      const code = next.join('');
      emitted.current = code;
      onChange?.(code);
      if (!filled(previous) && filled(next)) onComplete?.(code);
    },
    [onChange, onComplete],
  );

  function insert(raw: string, from = active) {
    const digits = digitsOf(raw);
    if (!digits) return;
    const next = [...slotsRef.current];
    const crossed: number[] = [];
    const step = reduce ? 0 : cascade;
    let index = from;
    for (const character of digits) {
      if (index >= length) break;
      next[index] = character;
      land(index, (index - from) * step);
      crossed.push(index);
      index += 1;
    }
    if (!crossed.length) return;
    commit(next);
    moveActive(Math.min(index, length - 1), crossed);
  }

  function clearSlot(index: number, stepBack = false) {
    if (!slotsRef.current[index]) {
      if (stepBack) jumpActive(index);
      return;
    }
    const next = [...slotsRef.current];
    next[index] = '';
    drive(index, 0);
    commit(next);
    if (stepBack) moveActive(index, [index]);
  }

  const busy = disabled || draining.current || status === 'success';

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (busy || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key;
    if (/^[0-9]$/.test(key)) {
      event.preventDefault();
      insert(key);
    } else if (key === 'Backspace') {
      event.preventDefault();
      if (slots[active]) clearSlot(active);
      else if (active > 0) clearSlot(active - 1, true);
    } else if (key === 'Delete') {
      event.preventDefault();
      clearSlot(active);
    } else if (key === 'ArrowLeft') {
      event.preventDefault();
      jumpActive(Math.max(active - 1, 0));
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      jumpActive(Math.min(active + 1, length - 1));
    } else if (key === 'Home') {
      event.preventDefault();
      jumpActive(0);
    } else if (key === 'End') {
      event.preventDefault();
      jumpActive(length - 1);
    }
  }

  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    if (busy) return;
    event.preventDefault();
    insert(event.clipboardData.getData('text'));
  }

  function onInput(event: FormEvent<HTMLInputElement>) {
    if (busy) return;
    const digits = digitsOf(event.currentTarget.value);
    if (!digits) return;
    insert(digits, digits.length === 1 ? active : 0);
  }

  function onRowMouseDown(event: MouseEvent<HTMLDivElement>) {
    if (disabled) return;
    event.preventDefault();
    const row = rowRef.current;
    if (row && !draining.current && status !== 'success') {
      const rect = row.getBoundingClientRect();
      const zoom = rect.width / (row.offsetWidth || rect.width) || 1;
      const index = Math.floor((event.clientX - rect.left) / zoom / pitch);
      jumpActive(Math.max(0, Math.min(index, firstEmpty(slotsRef.current))));
    }
    inputRef.current?.focus();
  }

  useEffect(() => {
    glide.current.clear();
    target.current = [];
    const next = Array.from({ length }, (_, index) => slotsRef.current[index] ?? '');
    slotsRef.current = next;
    setSlots(next);
    jumpActive(firstEmpty(next));
    const code = next.join('');
    if (code !== emitted.current) {
      emitted.current = code;
      onChange?.(code);
    }
    // The length change rebuilds the slots; later value updates are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [length]);

  useEffect(() => {
    if (value === undefined) return;
    const clean = digitsOf(value).slice(0, length);
    if (clean === emitted.current) return;
    emitted.current = clean;
    const previous = slotsRef.current;
    const next = toSlots(clean, length);
    const hidden = statusRef.current === 'success';
    const landing: number[] = [];
    const leaving: number[] = [];
    next.forEach((character, index) => {
      if (character === previous[index]) return;
      (character ? landing : leaving).push(index);
    });
    const step = live.current.reduce || hidden ? 0 : live.current.cascade;
    landing.forEach((index, order) => land(index, order * step));
    leaving.reverse().forEach((index, order) => {
      const mv = mvs[index];
      const drop = drops[index];
      if (!mv || !drop) return;
      if (hidden) {
        target.current[index] = 0;
        mv.jump(0);
        drop.jump(0);
      } else drive(index, 0, order * step);
    });
    slotsRef.current = next;
    setSlots(next);
    moveActive(firstEmpty(next), [...landing, ...leaving]);
    if (!filled(previous) && filled(next)) onComplete?.(clean);
  }, [value, length, land, drive, mvs, drops, moveActive, onComplete]);

  useEffect(() => {
    const previous = statusRef.current;
    if (status === 'success') {
      setVeiled(true);
      if (live.current.reduce) {
        openMv.jump(1);
        drops.forEach((drop) => drop.jump(1));
        checkMv.jump(1);
        return;
      }
      animate(openMv, 1, { duration: WASH_IN, ease: EASE_OUT });
      drops.forEach((drop, index) =>
        animate(drop, 1, { type: 'spring', duration: 0.3, bounce: 0, delay: SINK_DELAY + index * SINK_STEP }),
      );
      animate(checkMv, 1, {
        type: 'spring',
        duration: 0.35,
        bounce: live.current.bounce,
        delay: CHECK_DELAY,
      });
      return;
    }
    if (previous !== 'success') return;
    if (live.current.reduce) {
      openMv.jump(0);
      checkMv.jump(0);
      drops.forEach((drop) => drop.jump(0));
      setVeiled(false);
      return;
    }
    animate(checkMv, 0, { duration: 0.15, ease: EASE_OUT });
    void animate(openMv, 0, { duration: WASH_OUT, ease: EASE_OUT, delay: 0.06 }).then(() => {
      if (openMv.get() === 0) setVeiled(false);
    });
    drops.forEach((drop) => animate(drop, 0, { type: 'spring', duration: 0.3, bounce: 0, delay: 0.1 }));
  }, [status, openMv, checkMv, drops]);

  useEffect(() => {
    if (status !== 'error') return;
    const filledIndexes = slotsRef.current.flatMap((character, index) => (character ? [index] : []));
    if (!filledIndexes.length) return;
    filledIndexes.reverse();
    draining.current = true;
    const step = live.current.reduce ? 0 : live.current.cascade;
    filledIndexes.forEach((index, order) => drive(index, 0, order * step));
    moveActive(0, slotsRef.current.map((_, index) => index));
    drainTimer.current = setTimeout(
      () => {
        draining.current = false;
        commit(Array.from({ length }, () => ''));
      },
      live.current.reduce ? 300 : (filledIndexes.length - 1) * step + live.current.settle * 1000,
    );
    return () => {
      clearTimeout(drainTimer.current);
      draining.current = false;
    };
  }, [status, drive, moveActive, commit, length]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const view = slots.length === length ? slots : Array.from({ length }, (_, index) => slots[index] ?? '');
  const showCaret =
    caret && focused && !disabled && !veiled && status !== 'success' && (status === 'error' || !view[active]);

  return (
    <div
      className={className ? `code-slots ${className}` : 'code-slots'}
      style={
        {
          '--cs-size': `${slotSize}px`,
          '--cs-height': `${height}px`,
          '--cs-gap': `${gap}px`,
          '--cs-radius': `${Math.min(radius, slotSize / 2)}px`,
          '--cs-font': `${Math.round(slotSize * 0.5)}px`,
        } as CSSProperties
      }
    >
      <div
        ref={rowRef}
        className="code-slots__row"
        data-status={status}
        data-focused={focused ? '' : undefined}
        data-disabled={disabled ? '' : undefined}
        onMouseDown={onRowMouseDown}
      >
        <input
          ref={inputRef}
          id={id}
          className="code-slots__input"
          data-testid={testId}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          // Autofill and paste can include spaces. A maxLength would clip those before the digits are read.
          value=""
          aria-invalid={status === 'error'}
          aria-describedby={`${uid}-count`}
          disabled={disabled}
          readOnly={status === 'success'}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onChange={onInput}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {view.map((character, index) => (
          <Slot
            key={index}
            mv={mvs[index]!}
            drop={drops[index]!}
            char={mask && character ? '•' : character}
            active={focused && index === active}
            rise={rise}
            sink={Math.round(height * 0.5)}
          />
        ))}
        <motion.span className="code-slots__wash" aria-hidden="true" style={{ clipPath: washClip }}>
          <motion.span className="code-slots__check" style={{ transform: checkTransform, opacity: checkOpacity }}>
            <Check size={22} strokeWidth={2.5} />
          </motion.span>
        </motion.span>
        <motion.span
          className="code-slots__caret"
          aria-hidden="true"
          data-show={showCaret ? '' : undefined}
          style={{ transform: caretTransform }}
        >
          <span className="code-slots__caret-line" />
        </motion.span>
        <span id={`${uid}-count`} className="code-slots__sr" aria-live="polite">
          {status === 'success'
            ? 'Code accepted'
            : `${view.filter(Boolean).length} of ${length} digits entered`}
        </span>
      </div>
    </div>
  );
}

function Slot({
  mv,
  drop,
  char,
  active,
  rise,
  sink,
}: {
  mv: MotionValue<number>;
  drop: MotionValue<number>;
  char: string;
  active: boolean;
  rise: number;
  sink: number;
}) {
  const [shown, setShown] = useState(char);
  if (char && char !== shown) setShown(char);
  const fill = useTransform(mv, (amount) => `scale(${Math.max(amount, 0)})`);
  const lift = useTransform(
    [mv, drop],
    ([amount, sunk]: number[]) => `translateY(${(1 - (amount ?? 0)) * rise + Math.max(sunk ?? 0, 0) * sink}px)`,
  );
  const ink = useTransform(
    [mv, drop],
    ([amount, sunk]: number[]) => clamp(amount ?? 0) * (1 - clamp((sunk ?? 0) / SINK_FADE)),
  );
  return (
    <span
      className="code-slots__slot"
      data-active={active ? '' : undefined}
      data-filled={char ? '' : undefined}
      aria-hidden="true"
    >
      <motion.span className="code-slots__fill" style={{ transform: fill }} />
      {shown ? (
        <motion.span className="code-slots__digit" style={{ transform: lift, opacity: ink }}>
          {shown}
        </motion.span>
      ) : null}
    </span>
  );
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function digitsOf(raw: string | undefined): string {
  return String(raw ?? '').replace(/\D/g, '');
}

function toSlots(raw: string | undefined, length: number): string[] {
  const digits = digitsOf(raw).slice(0, length);
  return Array.from({ length }, (_, index) => digits[index] ?? '');
}

function firstEmpty(slots: string[]): number {
  const index = slots.indexOf('');
  return index === -1 ? slots.length - 1 : index;
}

function filled(slots: string[]): boolean {
  return slots.every(Boolean);
}
