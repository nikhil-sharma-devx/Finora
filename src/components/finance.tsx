/**
 * Finance-specific building blocks shared by several screens: category and
 * account badges, the transaction row, bill status, and the pickers used in
 * forms.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { isArchived } from '@/db/accounts-repository';
import { accountLabel, accountTypeInfo } from '@/domain/accounts';
import { BILL_STATUS_LABEL, type BillStatus } from '@/domain/credit-card';
import { formatDay, formatTime } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import type { Account, Category, Transaction } from '@/domain/types';
import { Icon } from '@/ui/icon';
import { IconBadge, ListRow, Money, Pill, Text } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';

export function CategoryBadge({ category, size = 40 }: { category: Category | undefined; size?: number }) {
  const t = useTheme();
  return <IconBadge icon={category?.icon ?? 'circle-ellipsis'} color={category?.color ?? t.textMuted} size={size} />;
}

export function AccountBadge({ account, size = 40 }: { account: Pick<Account, 'type'>; size?: number }) {
  const info = accountTypeInfo(account.type);
  return <IconBadge icon={info.icon} color={info.color} size={size} />;
}

export const TRANSFER_BADGE_COLOR = '#64748B';

function accountName(accounts: ReadonlyMap<string, Account> | undefined, id: string | null): string {
  if (!id) return 'Outside Finora';
  const account = accounts?.get(id);
  return account ? accountLabel(account) : 'Deleted account';
}

export function TransactionRow({
  transaction,
  categories,
  accounts,
  currency,
  onPress,
  showDate = false,
}: {
  transaction: Transaction;
  categories: ReadonlyMap<string, Category>;
  accounts?: ReadonlyMap<string, Account>;
  currency: CurrencyCode;
  onPress: () => void;
  showDate?: boolean;
}) {
  const isTransfer = transaction.kind === 'transfer';
  const category = transaction.categoryId ? categories.get(transaction.categoryId) : undefined;
  const title = isTransfer ? transaction.note || 'Transfer' : transaction.note || category?.name || 'Uncategorised';
  const detail = isTransfer
    ? `${accountName(accounts, transaction.accountId)} → ${accountName(accounts, transaction.toAccountId)}`
    : [transaction.note ? category?.name : null, transaction.accountId ? accountName(accounts, transaction.accountId) : null]
        .filter(Boolean)
        .join(' · ');

  return (
    <ListRow
      onPress={onPress}
      left={isTransfer ? <IconBadge icon="arrow-left-right" color={TRANSFER_BADGE_COLOR} /> : <CategoryBadge category={category} />}
      title={title}
      subtitle={[
        showDate ? formatDay(transaction.occurredOn) : null,
        transaction.occurredTime ? formatTime(transaction.occurredTime) : null,
        detail || null,
      ]
        .filter(Boolean)
        .join(' · ')}
      right={<Money minor={transaction.amountMinor} kind={transaction.kind} currency={currency} />}
    />
  );
}

export function BillStatusPill({ status }: { status: BillStatus }) {
  const tone = status === 'paid' ? 'success' : status === 'overdue' ? 'danger' : status === 'no_due' ? 'neutral' : 'warning';
  return <Pill label={BILL_STATUS_LABEL[status]} tone={tone} />;
}

/** A form row that opens a sheet to pick something. */
function PickerField({ label, value, left, onPress }: { label: string; value: string; left?: React.ReactNode; onPress: () => void }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}. Change`}
        onPress={onPress}
        style={({ pressed }) => [styles.fieldBox, { backgroundColor: t.surface, borderColor: t.border }, pressed && { opacity: 0.7 }]}>
        {left}
        <Text variant="body" style={styles.flex} numberOfLines={1}>
          {value}
        </Text>
        <Icon name="chevron-down" size={18} color={t.textSubtle} />
      </Pressable>
    </View>
  );
}

export function CategoryPicker({
  label = 'Category',
  categories,
  value,
  onChange,
  onManage,
}: {
  label?: string;
  categories: readonly Category[];
  value: string | null;
  onChange: (id: string) => void;
  onManage?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = categories.find((c) => c.id === value);
  return (
    <>
      <PickerField
        label={label}
        value={selected?.name ?? 'Choose a category'}
        left={selected ? <CategoryBadge category={selected} size={28} /> : undefined}
        onPress={() => setOpen(true)}
      />
      <CategorySheet visible={open} title={label} categories={categories} value={value} onPick={onChange} onClose={() => setOpen(false)} onManage={onManage} />
    </>
  );
}

/** A sheet with a grid of categories; picking one closes it. */
export function CategorySheet({
  visible,
  title,
  message,
  categories,
  value,
  onPick,
  onClose,
  onManage,
}: {
  visible: boolean;
  title: string;
  message?: string;
  categories: readonly Category[];
  value: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
  onManage?: () => void;
}) {
  const t = useTheme();
  const setOpen = (next: boolean) => {
    if (!next) onClose();
  };
  return (
    <>
      <Sheet visible={visible} title={title} onClose={onClose}>
        {message ? (
          <Text variant="caption" tone="muted">
            {message}
          </Text>
        ) : null}
        <View style={styles.grid}>
          {categories.map((c) => {
            const isSelected = c.id === value;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={c.name}
                onPress={() => {
                  onPick(c.id);
                  setOpen(false);
                }}
                style={[styles.gridCell, { borderColor: isSelected ? t.primary : 'transparent', backgroundColor: isSelected ? t.primarySoft : 'transparent' }]}>
                <CategoryBadge category={c} size={44} />
                <Text variant="caption" center numberOfLines={2}>
                  {c.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {onManage && (
          <ListRow
            title="Manage categories"
            left={<IconBadge icon="tags" color={t.primary} size={36} />}
            chevron
            onPress={() => {
              setOpen(false);
              onManage();
            }}
          />
        )}
      </Sheet>
    </>
  );
}

export function AccountSelect({
  label,
  accounts,
  value,
  onChange,
  noneLabel,
  exclude,
  includeArchived = false,
}: {
  label: string;
  accounts: readonly Account[];
  value: string | null;
  onChange: (id: string | null) => void;
  /** Adds an option for "no account / not tracked in Finora". */
  noneLabel?: string;
  exclude?: string | null;
  /**
   * Archived accounts are hidden by default. The currently chosen one always
   * stays visible, so editing an old transaction keeps its account.
   */
  includeArchived?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const selected = accounts.find((a) => a.id === value);
  const options = accounts.filter((a) => a.id !== exclude && (includeArchived || a.id === value || !isArchived(a)));
  return (
    <>
      <PickerField
        label={label}
        value={selected ? accountLabel(selected) : (noneLabel ?? 'Choose an account')}
        left={selected ? <AccountBadge account={selected} size={28} /> : undefined}
        onPress={() => setOpen(true)}
      />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        {options.map((a) => (
          <ListRow
            key={a.id}
            title={accountLabel(a)}
            subtitle={[a.institution || accountTypeInfo(a.type).label, isArchived(a) ? 'Archived' : null].filter(Boolean).join(' · ')}
            left={<AccountBadge account={a} />}
            right={a.id === value ? <Icon name="check" size={20} color={t.primary} /> : undefined}
            onPress={() => {
              onChange(a.id);
              setOpen(false);
            }}
          />
        ))}
        {noneLabel && (
          <ListRow
            title={noneLabel}
            left={<IconBadge icon="circle-ellipsis" color={t.textMuted} />}
            right={value === null ? <Icon name="check" size={20} color={t.primary} /> : undefined}
            onPress={() => {
              onChange(null);
              setOpen(false);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { gap: space.xs + 2 },
  fieldBox: { flexDirection: 'row', alignItems: 'center', gap: space.md, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md + 2, minHeight: 50 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm },
  gridCell: { width: '25%', alignItems: 'center', gap: space.xs + 2, paddingVertical: space.sm, paddingHorizontal: space.xs, borderRadius: radius.md, borderWidth: 1.5 },
});
