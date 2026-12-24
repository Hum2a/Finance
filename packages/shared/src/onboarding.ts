/**
 * Onboarding/setup checklist progress and demo-mode seed guard (PRJ-2125).
 */

export interface OnboardingState {
  readonly accountCount: number;
  readonly balanceSnapshotCount: number;
  readonly billCount: number;
  readonly importedTransactionCount: number;
  readonly categoryRuleCount: number;
  readonly goalCount: number;
  readonly notificationsConfigured: boolean;
}

export interface OnboardingStep {
  readonly id: string;
  readonly title: string;
  readonly href: string;
  readonly completed: boolean;
  readonly required: boolean;
}

export function evaluateOnboardingChecklist(state: OnboardingState): {
  readonly steps: OnboardingStep[];
  readonly completedCount: number;
  readonly totalCount: number;
  readonly percentComplete: number;
  readonly isComplete: boolean;
} {
  const steps: OnboardingStep[] = [
    { id: 'import', title: 'Import first bank/Emma statement', href: '/spending/imports', completed: state.importedTransactionCount > 0, required: false },
    { id: 'account', title: 'Add a savings or bank account', href: '/accounts', completed: state.accountCount > 0, required: true },
    { id: 'balance', title: 'Record a balance snapshot', href: '/overview?action=quick-update', completed: state.balanceSnapshotCount > 0, required: true },
    { id: 'bill', title: 'Track recurring bills', href: '/bills', completed: state.billCount > 0, required: false },
    { id: 'rules', title: 'Create category rules', href: '/spending/rules', completed: state.categoryRuleCount > 0, required: false },
    { id: 'goal', title: 'Set a savings goal', href: '/planning', completed: state.goalCount > 0, required: false },
    { id: 'notify', title: 'Configure reminder notifications', href: '/settings/notifications', completed: state.notificationsConfigured, required: false },
  ];
  const completedCount = steps.filter((s) => s.completed).length;
  const totalCount = steps.length;
  const percentComplete = Math.round((completedCount / totalCount) * 100);
  const isComplete = steps.filter((s) => s.required).every((s) => s.completed) && completedCount === totalCount;
  return { steps, completedCount, totalCount, percentComplete, isComplete };
}
