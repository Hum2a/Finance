// Calendar popover on the Animate UI popover. Month changes and the selection pill use Motion.
import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { londonDate } from '@finance/shared';
import { Popover, PopoverContent, PopoverTrigger } from '../animate-ui/popover';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import {
  WEEKDAYS,
  addDays,
  dayAccessibleName,
  daysInMonth,
  formatIsoDate,
  formatIsoMonth,
  isoDate,
  isoMonth,
  monthMatrix,
  monthName,
  parseIsoDate,
  parseIsoMonth,
  shiftMonth,
  withinBounds,
  yearOptions,
  type CalendarDay,
  type CalendarMonth,
} from './model';
import './date-field.css';

type PickerProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'defaultValue' | 'min' | 'max' | 'onChange'
> & {
  value?: string;
  defaultValue?: string;
  min?: string | undefined;
  max?: string | undefined;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
};

export function DateField(props: PickerProps) {
  return <Picker mode="date" {...props} />;
}

export function MonthField(props: PickerProps) {
  return <Picker mode="month" {...props} />;
}

function Picker({
  mode,
  value,
  defaultValue,
  min,
  max,
  onChange,
  disabled,
  required,
  name,
  id,
  placeholder,
  ...rest
}: PickerProps & { mode: 'date' | 'month' }) {
  const today = londonDate();
  const controlled = value !== undefined;
  const [uncontrolled, setUncontrolled] = useState(defaultValue ?? '');
  const committed = controlled ? value : uncontrolled;
  const [draft, setDraft] = useState(committed);
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<CalendarMonth>(() => viewFor(committed, today));
  const [cursor, setCursor] = useState(committed || today);
  const [direction, setDirection] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const [fieldLabel, setFieldLabel] = useState<string>();
  useLayoutEffect(() => {
    const input = inputRef.current;
    const label = input?.closest('label');
    if (!input || !label || input.getAttribute('aria-label')) return;
    const text = Array.from(label.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
    if (text) setFieldLabel(text);
  }, []);
  const shown = editing ? draft : committed;
  const formatted = mode === 'date' ? formatIsoDate(committed) : formatIsoMonth(committed);
  const empty = !formatted;

  function show(next: CalendarMonth, travel: number) {
    setDirection(travel);
    setView(next);
  }

  function moveView(delta: number) {
    const next = shiftMonth(view, delta);
    show(next, delta > 0 ? 1 : -1);
    if (mode !== 'date') return;
    const day = Math.min(Number(cursor.slice(8)) || 1, daysInMonth(next.year, next.month));
    const candidate = isoDate({ year: next.year, month: next.month, day });
    if (withinBounds(candidate, min, max)) setCursor(candidate);
  }

  function commit(next: string) {
    setDraft(next);
    setEditing(false);
    if (!controlled) setUncontrolled(next);
    onChange?.({
      target: { value: next },
      currentTarget: { value: next },
    } as ChangeEvent<HTMLInputElement>);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value;
    setDraft(next);
    const complete = next === '' || (mode === 'date' ? parseIsoDate(next) : parseIsoMonth(next));
    if (!complete) return;
    if (!controlled) setUncontrolled(next);
    onChange?.(event);
  }

  function choose(next: string) {
    commit(next);
    setOpen(false);
    setEditing(false);
  }

  function openPicker() {
    if (disabled) return;
    const base = viewFor(committed, today);
    setDirection(0);
    setView(base);
    setCursor(mode === 'date' ? committed || today : `${base.year}-${String(base.month).padStart(2, '0')}`);
    setOpen(true);
  }

  const years = yearOptions(today, { min, max, value: committed || undefined });
  const label = mode === 'date' ? 'Choose a date' : 'Choose a month';

  return (
    <span className={`date-field${editing ? ' is-editing' : ''}${empty ? ' is-empty' : ''}`}>
      <span className="date-field-face" aria-hidden="true">
        {editing ? '' : (formatted ?? placeholder ?? (mode === 'date' ? 'Choose a date' : 'Choose a month'))}
      </span>
      <input
        {...rest}
        ref={inputRef}
        id={id}
        name={name}
        disabled={disabled}
        required={required}
        value={shown}
        placeholder={placeholder ?? (mode === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM')}
        autoComplete="off"
        inputMode="numeric"
        title="Alt+Down opens the calendar"
        {...(rest['aria-label'] || fieldLabel ? { 'aria-label': rest['aria-label'] ?? fieldLabel } : {})}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="Alt+ArrowDown"
        aria-invalid={committed !== '' && !withinBounds(committed, min, max) ? true : undefined}
        onFocus={(event) => {
          setEditing(true);
          setDraft(committed);
          event.target.select();
        }}
        onBlur={() => {
          if (open) return;
          setEditing(false);
          setDraft(committed);
        }}
        onChange={handleChange}
        onKeyDown={(event) => {
          if (event.altKey && event.key === 'ArrowDown') {
            event.preventDefault();
            openPicker();
          }
        }}
      />
      <Popover open={open} onOpenChange={(next) => (next ? openPicker() : setOpen(false))}>
        <PopoverTrigger asChild>
          <button type="button" className="date-field-open" aria-label={label} data-testid="date-field-open">
            <CalendarDays size={16} aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="date-popover"
          label={label}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cursorRef.current?.focus();
          }}
        >
          <div className="date-popover-head">
            <NavButton
              label={mode === 'date' ? 'Previous month' : 'Previous year'}
              disabled={atBound(view, -1, min, mode)}
              onClick={() => moveView(mode === 'date' ? -1 : -12)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </NavButton>
            {mode === 'date' ? (
              <select
                aria-label="Month"
                value={view.month}
                onChange={(event) => show({ year: view.year, month: Number(event.target.value) }, 0)}
              >
                {Array.from({ length: 12 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {monthName(index + 1)}
                  </option>
                ))}
              </select>
            ) : null}
            <select
              aria-label="Year"
              value={view.year}
              onChange={(event) => show({ ...view, year: Number(event.target.value) }, 0)}
            >
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            <NavButton
              label={mode === 'date' ? 'Next month' : 'Next year'}
              disabled={atBound(view, 1, max, mode)}
              onClick={() => moveView(mode === 'date' ? 1 : 12)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </NavButton>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={mode === 'date' ? `${view.year}-${view.month}` : String(view.year)}
              initial={reduced || direction === 0 ? false : { opacity: 0, x: direction * 18 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduced ? { opacity: 1 } : { opacity: 0, x: direction * -18 }}
              transition={{ duration: reduced ? 0 : 0.16 }}
            >
              {mode === 'date' ? (
                <DayGrid
                  view={view}
                  cursor={cursor}
                  cursorRef={cursorRef}
                  today={today}
                  selected={parseIsoDate(committed) ? committed : ''}
                  min={min}
                  max={max}
                  reduced={reduced}
                  onCursor={(next, travel) => {
                    setCursor(isoDate(next));
                    if (next.year !== view.year || next.month !== view.month) {
                      show({ year: next.year, month: next.month }, travel);
                    }
                    requestAnimationFrame(() => cursorRef.current?.focus());
                  }}
                  onChoose={choose}
                />
              ) : (
                <MonthGrid
                  year={view.year}
                  selected={committed}
                  today={today.slice(0, 7)}
                  min={min}
                  max={max}
                  reduced={reduced}
                  onChoose={choose}
                />
              )}
            </motion.div>
          </AnimatePresence>
          <div className="date-popover-foot">
            <button
              type="button"
              disabled={!withinBounds(mode === 'date' ? today : today.slice(0, 7), min, max)}
              onClick={() => choose(mode === 'date' ? today : today.slice(0, 7))}
            >
              {mode === 'date' ? 'Today' : 'This month'}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    </span>
  );
}

function DayGrid({
  view,
  cursor,
  cursorRef,
  today,
  selected,
  min,
  max,
  reduced,
  onCursor,
  onChoose,
}: {
  view: CalendarMonth;
  cursor: string;
  cursorRef: { current: HTMLButtonElement | null };
  today: string;
  selected: string;
  min?: string | undefined;
  max?: string | undefined;
  reduced: boolean;
  onCursor: (day: CalendarDay, travel: number) => void;
  onChoose: (value: string) => void;
}) {
  const weeks = monthMatrix(view);
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, iso: string) {
    const parsed = parseIsoDate(iso);
    if (!parsed) return;
    const go = (next: CalendarDay) => {
      if (!withinBounds(isoDate(next), min, max)) return;
      event.preventDefault();
      const travel = next.year * 12 + next.month === view.year * 12 + view.month ? 0 : next.year * 12 + next.month > view.year * 12 + view.month ? 1 : -1;
      onCursor(next, travel);
    };
    if (event.key === 'ArrowLeft') go(addDays(parsed, -1));
    else if (event.key === 'ArrowRight') go(addDays(parsed, 1));
    else if (event.key === 'ArrowUp') go(addDays(parsed, -7));
    else if (event.key === 'ArrowDown') go(addDays(parsed, 7));
    else if (event.key === 'PageUp') go(shiftDay(parsed, event.shiftKey ? -12 : -1));
    else if (event.key === 'PageDown') go(shiftDay(parsed, event.shiftKey ? 12 : 1));
    else if (event.key === 'Home' || event.key === 'End') {
      const week = weeks.find((row) => row.includes(iso)) ?? [];
      const target = event.key === 'Home' ? week.find(Boolean) : [...week].reverse().find(Boolean);
      if (target) {
        const day = parseIsoDate(target);
        if (day) go(day);
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (withinBounds(iso, min, max)) onChoose(iso);
    }
  }
  return (
    <>
      <div className="date-weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="date-grid" role="grid" aria-label="Days">
        {weeks.flatMap((week, weekIndex) =>
          week.map((iso, index) =>
            iso ? (
              <button
                key={iso}
                type="button"
                role="gridcell"
                className="date-day"
                ref={iso === cursor ? cursorRef : undefined}
                tabIndex={iso === cursor ? 0 : -1}
                aria-selected={iso === selected}
                aria-label={dayAccessibleName(iso)}
                data-today={iso === today ? 'true' : undefined}
                disabled={!withinBounds(iso, min, max)}
                onClick={() => onChoose(iso)}
                onKeyDown={(event) => onKeyDown(event, iso)}
              >
                {iso === selected ? (
                  <motion.span
                    className="date-day-fill"
                    {...(reduced
                      ? {}
                      : {
                          layoutId: 'date-selection',
                          transition: { type: 'spring' as const, stiffness: 520, damping: 38 },
                        })}
                  />
                ) : null}
                <span>{Number(iso.slice(8))}</span>
              </button>
            ) : (
              <span key={`empty-${weekIndex}-${index}`} />
            ),
          ),
        )}
      </div>
    </>
  );
}

function MonthGrid({
  year,
  selected,
  today,
  min,
  max,
  reduced,
  onChoose,
}: {
  year: number;
  selected: string;
  today: string;
  min?: string | undefined;
  max?: string | undefined;
  reduced: boolean;
  onChoose: (value: string) => void;
}) {
  return (
    <div className="date-months" role="grid" aria-label="Months">
      {Array.from({ length: 12 }, (_, index) => {
        const value = isoMonth({ year, month: index + 1 });
        const selectedMonth = value === selected;
        return (
          <button
            key={value}
            type="button"
            role="gridcell"
            className="date-month"
            aria-selected={selectedMonth}
            aria-label={`${monthName(index + 1)} ${year}`}
            data-today={value === today ? 'true' : undefined}
            disabled={!withinBounds(value, min, max)}
            onClick={() => onChoose(value)}
          >
            {selectedMonth ? (
              <motion.span
                className="date-month-fill"
                {...(reduced
                  ? {}
                  : {
                      layoutId: 'month-selection',
                      transition: { type: 'spring' as const, stiffness: 520, damping: 38 },
                    })}
              />
            ) : null}
            <span>{monthName(index + 1).slice(0, 3)}</span>
          </button>
        );
      })}
    </div>
  );
}

function NavButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      className="date-popover-nav"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      {...(reduced || disabled ? {} : { whileTap: { scale: 0.92 } })}
    >
      {children}
    </motion.button>
  );
}

function viewFor(value: string, today: string): CalendarMonth {
  return parseIsoDate(value) ?? parseIsoMonth(value) ?? parseIsoDate(today) ?? { year: 2000, month: 1 };
}

function shiftDay(day: CalendarDay, months: number): CalendarDay {
  const next = shiftMonth(day, months);
  const limit = new Date(Date.UTC(next.year, next.month, 0)).getUTCDate();
  return { ...next, day: Math.min(day.day, limit) };
}

function atBound(view: CalendarMonth, delta: number, bound: string | undefined, mode: 'date' | 'month'): boolean {
  if (!bound) return false;
  const next = shiftMonth(view, mode === 'date' ? delta : delta * 12);
  if (mode === 'month') {
    const year = Number(bound.slice(0, 4));
    return delta < 0 ? next.year < year : next.year > year;
  }
  if (delta < 0) {
    const last = isoDate({ year: next.year, month: next.month, day: daysInMonth(next.year, next.month) });
    return last < bound;
  }
  return isoDate({ year: next.year, month: next.month, day: 1 }) > bound;
}
