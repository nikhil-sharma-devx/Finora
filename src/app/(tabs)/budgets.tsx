import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { BudgetsView } from '@/features/plan/budgets-view';
import { GoalsView } from '@/features/plan/goals-view';
import { RecurringView } from '@/features/plan/recurring-view';
import { ProLock } from '@/features/pro/pro-lock';
import { useIsPro } from '@/features/pro/use-is-pro';
import { HeaderActions } from '@/features/privacy/privacy-toggle';
import { IconButton, Screen, ScreenHeader, Segmented } from '@/ui/primitives';

type View = 'budgets' | 'recurring' | 'goals';

const ADD_ROUTE = { budgets: '/budget', recurring: '/recurring-form', goals: '/goal-form' } as const;
const ADD_LABEL = { budgets: 'Add budget', recurring: 'Add recurring item', goals: 'Create a goal' } as const;

/** The Plan tab: budgets, recurring bills and income, and savings goals. */
export default function PlanScreen() {
  const isPro = useIsPro();
  const params = useLocalSearchParams<{ view?: View }>();
  const [view, setView] = useState<View>(params.view ?? 'budgets');

  // Opening Plan from Home's "Coming up" shows the recurring list (adjusting state when the param changes).
  const [seenParam, setSeenParam] = useState(params.view);
  if (params.view !== seenParam) {
    setSeenParam(params.view);
    if (params.view) setView(params.view);
  }

  return (
    <Screen tabBar>
      <ScreenHeader
        title="Plan"
        right={
          <HeaderActions>
            <IconButton icon="plus" label={ADD_LABEL[view]} variant="primary" onPress={() => router.push(ADD_ROUTE[view])} />
          </HeaderActions>
        }
      />
      <Segmented
        options={[
          { value: 'budgets', label: 'Budgets' },
          { value: 'recurring', label: 'Recurring' },
          { value: 'goals', label: 'Goals' },
        ]}
        value={view}
        onChange={setView}
      />
      {!isPro ? (
        <ProLock feature="Planning" />
      ) : view === 'budgets' ? (
        <BudgetsView />
      ) : view === 'recurring' ? (
        <RecurringView />
      ) : (
        <GoalsView />
      )}
    </Screen>
  );
}
