import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatPence,
  parsePoundsToPence,
  summariseGoal,
  type Goal,
  type GoalInput,
  type GoalStatus,
} from '@finance/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { Archive, CheckCircle2, Flag, Pencil, Plus, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { AnimatedButton } from '../components/animate-ui/button';
import { Button } from '../components/ui/button';
import { DateField } from '../components/date-field/DateField';
import { Dialog } from '../components/ui/dialog';
import { MoneyTicker } from '../components/magic-ui/number-ticker';
import { ApiError, loadOverview } from '../sheet/api';
import { GOALS_KEY, archiveGoal, createGoal, loadGoals, updateGoal } from './api';
import { usePlanningInputs } from './usePlanningInputs';
import type { Parameters } from './types';

const STATUS: Record<GoalStatus, { label: string; icon: typeof CheckCircle2; className: string }> = {
  achieved: { label: 'Reached', icon: CheckCircle2, className: 'goal-badge achieved' },
  on_track: { label: 'On track', icon: TrendingUp, className: 'goal-badge on-track' },
  behind: { label: 'Behind', icon: TrendingDown, className: 'goal-badge behind' },
};

export function GoalsPage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => loadOverview() });
  const goals = useQuery({ queryKey: GOALS_KEY, queryFn: loadGoals });
  const planning = usePlanningInputs(overview.data);
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: archiveGoal,
    onSuccess: async () => {
      setStatus('Goal archived.');
      await queryClient.invalidateQueries({ queryKey: GOALS_KEY });
    },
    onError: () => setStatus('Could not archive the goal.'),
  });

  return (
    <motion.div className="sheet goals-page" data-testid="goals" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <header className="sheet-toolbar">
        <div>
          <p className="eyebrow">WHAT YOU ARE SAVING FOR</p>
          <h1>
            Goals<span className="heading-dot">.</span>
          </h1>
          <p className="page-description">Link accounts to a target and see what it takes to get there.</p>
        </div>
        <AnimatedButton data-testid="add-goal" onClick={() => setEditing('new')}>
          <Plus size={16} /> Add goal
        </AnimatedButton>
      </header>
      {status ? (
        <p role="status" className="hint">
          {status}
        </p>
      ) : null}
      {goals.isError ? (
        <p role="alert" className="sheet-status">
          Could not load goals.{' '}
          <button type="button" className="link-button" onClick={() => void goals.refetch()}>
            Try again
          </button>
        </p>
      ) : null}
      {goals.isPending ? <p className="sheet-status">Loading goals…</p> : null}
      {goals.data && goals.data.length === 0 ? (
        <section className="panel goals-empty">
          <Target size={28} aria-hidden="true" />
          <h2>No goals yet</h2>
          <p className="hint">A house deposit, a rainy-day fund, a trip. Add one and link the accounts that hold it.</p>
          <Button onClick={() => setEditing('new')}>
            <Plus size={16} /> Add your first goal
          </Button>
        </section>
      ) : null}
      <div className="goal-grid">
        <AnimatePresence initial={false}>
          {(goals.data ?? []).map((goal) => (
            <GoalCard
              key={goal.id}
              goal={goal}
              inputs={planning.inputs}
              accountNames={new Map((overview.data?.accounts ?? []).map((row) => [row.account.id, `${row.provider.name} ${row.account.name}`]))}
              onEdit={() => setEditing(goal)}
              onArchive={() => archive.mutate(goal.id)}
            />
          ))}
        </AnimatePresence>
      </div>
      <p className="hint goals-note">
        Progress uses the latest balances of linked accounts. The forecast holds today's rates, adds scheduled and
        planned deposits and any Lifetime ISA bonus, and is an estimate, not a promise. The monthly amount assumes
        deposits at each month end earning the linked accounts' blended rate.
      </p>
      {editing ? (
        <GoalDialog
          goal={editing === 'new' ? null : editing}
          accounts={(overview.data?.accounts ?? []).map((row) => ({
            id: row.account.id,
            label: `${row.provider.name} ${row.account.name}`,
            balancePence: row.latestBalancePence,
          }))}
          onClose={() => setEditing(null)}
          onSaved={(message) => setStatus(message)}
        />
      ) : null}
    </motion.div>
  );
}

function GoalCard({
  goal,
  inputs,
  accountNames,
  onEdit,
  onArchive,
}: {
  goal: Goal;
  inputs: Parameters | null;
  accountNames: ReadonlyMap<string, string>;
  onEdit: () => void;
  onArchive: () => void;
}) {
  const summary = inputs
    ? summariseGoal({
        today: inputs.today,
        targetPence: goal.targetPence,
        targetDate: goal.targetDate,
        manualPence: goal.manualPence,
        linked: inputs.accounts.filter((account) => goal.accountIds.includes(account.id)),
        entries: inputs.entries,
        settings: inputs.settings,
        lisaSubscribedPence: inputs.lisaSubscribedPence,
      })
    : null;
  const badge = summary ? STATUS[summary.status] : null;
  return (
    <motion.article
      layout
      className="panel goal-card"
      data-testid={`goal-${goal.id}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
    >
      <header className="goal-head">
        <div>
          <h2>{goal.name}</h2>
          <span className="hint">
            <Flag size={12} aria-hidden="true" /> {formatPence(goal.targetPence)} by {goal.targetDate}
          </span>
        </div>
        {badge ? (
          <span className={badge.className} data-testid={`goal-status-${goal.id}`}>
            <badge.icon size={13} aria-hidden="true" /> {badge.label}
          </span>
        ) : null}
      </header>
      {summary ? (
        <>
          <div className="goal-progress">
            <strong data-testid={`goal-current-${goal.id}`}>
              <MoneyTicker pence={summary.currentPence} />
            </strong>
            <span className="hint">of {formatPence(goal.targetPence)}</span>
          </div>
          <div
            className="bar goal-bar"
            role="progressbar"
            aria-label={`${goal.name} progress`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(summary.progressBps / 100)}
          >
            <motion.span initial={{ width: 0 }} animate={{ width: `${summary.progressBps / 100}%` }} />
          </div>
          <dl className="goal-figures">
            <div>
              <dt>Needed each month</dt>
              <dd data-testid={`goal-monthly-${goal.id}`}>{formatPence(summary.requiredMonthlyPence)}</dd>
            </div>
            <div>
              <dt>Forecast at target</dt>
              <dd>{formatPence(summary.forecastAtTargetPence)}</dd>
            </div>
            <div>
              <dt>Months left</dt>
              <dd>{summary.monthsLeft}</dd>
            </div>
          </dl>
          <p className="hint">
            {goal.accountIds.length === 0
              ? 'Tracked by hand.'
              : `Linked: ${goal.accountIds.map((id) => accountNames.get(id) ?? 'Removed account').join(', ')}`}
          </p>
        </>
      ) : (
        <p className="hint">Working out progress…</p>
      )}
      <footer className="form-actions">
        <Button variant="outline" size="sm" onClick={onEdit} data-testid={`edit-goal-${goal.id}`}>
          <Pencil size={14} /> Edit
        </Button>
        <Button variant="ghost" size="sm" onClick={onArchive} aria-label={`Archive ${goal.name}`}>
          <Archive size={14} /> Archive
        </Button>
      </footer>
    </motion.article>
  );
}

function GoalDialog({
  goal,
  accounts,
  onClose,
  onSaved,
}: {
  goal: Goal | null;
  accounts: { id: string; label: string; balancePence: number | null }[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? (goal.targetPence / 100).toFixed(2) : '');
  const [date, setDate] = useState(goal?.targetDate ?? '');
  const [linked, setLinked] = useState<string[]>(goal?.accountIds ?? []);
  const [manual, setManual] = useState(goal?.manualPence != null ? (goal.manualPence / 100).toFixed(2) : '');
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: GoalInput) => (goal ? updateGoal(goal.id, input) : createGoal(input)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: GOALS_KEY });
      onSaved(goal ? 'Goal updated.' : 'Goal added.');
      onClose();
    },
    onError: (reason) => setError(reason instanceof ApiError ? reason.message : 'Could not save the goal.'),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const targetPence = parsePoundsToPence(target);
    const manualPence = manual.trim() ? parsePoundsToPence(manual) : null;
    if (!name.trim()) return setError('Give the goal a name.');
    if (targetPence == null || targetPence <= 0) return setError('Enter a target amount like 15,000.');
    if (!date) return setError('Choose a target date.');
    if (manual.trim() && (manualPence == null || manualPence < 0)) return setError('Enter the amount saved so far like 2,500.');
    setError(null);
    save.mutate({
      name: name.trim(),
      targetPence,
      targetDate: date,
      accountIds: linked,
      manualPence: linked.length === 0 ? manualPence : null,
      notes: notes.trim() || null,
    });
  }

  return (
    <Dialog
      open
      drawer
      onClose={onClose}
      title={goal ? 'Edit goal' : 'Add a goal'}
      description="Set a target, a date, and the accounts that hold the money."
      testId="goal-dialog"
    >
      <form className="activity-form" onSubmit={submit} noValidate>
        <label>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="House deposit" data-testid="goal-name" />
        </label>
        <div className="form-pair">
          <label>
            Target (£)
            <input value={target} inputMode="decimal" onChange={(event) => setTarget(event.target.value)} placeholder="25,000" data-testid="goal-target" />
          </label>
          <label>
            Target date
            <DateField value={date} onChange={(event) => setDate(event.target.value)} data-testid="goal-date" />
          </label>
        </div>
        <fieldset className="goal-accounts">
          <legend>Linked accounts</legend>
          {accounts.length === 0 ? <p className="hint">No accounts yet. Track this goal by hand below.</p> : null}
          {accounts.map((account) => (
            <label key={account.id} className="check">
              <input
                type="checkbox"
                checked={linked.includes(account.id)}
                data-testid={`goal-account-${account.id}`}
                onChange={(event) =>
                  setLinked((current) =>
                    event.target.checked ? [...current, account.id] : current.filter((id) => id !== account.id),
                  )
                }
              />
              {account.label}
              <span className="hint">{account.balancePence == null ? 'No balance' : formatPence(account.balancePence)}</span>
            </label>
          ))}
        </fieldset>
        {linked.length === 0 ? (
          <label>
            Saved so far (£)
            <input value={manual} inputMode="decimal" onChange={(event) => setManual(event.target.value)} placeholder="0" data-testid="goal-manual" />
            <span className="hint">Used only when no accounts are linked.</span>
          </label>
        ) : null}
        <label>
          Notes
          <textarea value={notes} rows={2} onChange={(event) => setNotes(event.target.value)} />
        </label>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <AnimatedButton type="submit" disabled={save.isPending} data-testid="goal-save">
            {save.isPending ? 'Saving…' : goal ? 'Save goal' : 'Add goal'}
          </AnimatedButton>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
