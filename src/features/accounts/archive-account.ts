import { useSQLiteContext } from 'expo-sqlite';
import { Alert } from 'react-native';

import { archiveAccount, unarchiveAccount } from '@/db/accounts-repository';
import { accountLabel } from '@/domain/accounts';
import type { CurrencyCode } from '@/domain/money';
import type { AccountWithBalance } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useToast } from '@/ui/toast';

import { archiveWarning } from './archive-warning';

export { archiveWarning } from './archive-warning';

/** Archive (with confirmation and an undo toast) and unarchive. */
export function useArchiveAccount(currency: CurrencyCode) {
  const db = useSQLiteContext();
  const toast = useToast();
  const formatMoney = useFormatMoney();

  async function unarchive(account: AccountWithBalance, quiet = false) {
    await unarchiveAccount(db, account.id);
    if (!quiet) toast({ message: `${accountLabel(account)} is back in your accounts` });
  }

  function archive(account: AccountWithBalance, onArchived?: () => void) {
    Alert.alert(`Archive ${accountLabel(account)}?`, archiveWarning(account, formatMoney(Math.abs(account.balanceMinor), currency)), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Archive',
        onPress: async () => {
          await archiveAccount(db, account.id);
          toast({ message: 'Account archived', action: { label: 'Undo', onPress: () => void unarchive(account, true) } });
          onArchived?.();
        },
      },
    ]);
  }

  return { archive, unarchive };
}
