/** "Save as template" from the transaction form: name it, and choose whether the amount is part of it. */
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { saveTemplate, TEMPLATE_NAME_MAX, type TemplateInput } from '@/db/templates-repository';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Button, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { compactMoney } from './use-quick-log';

export function SaveTemplateSheet({
  visible,
  onClose,
  draft,
  suggestedName,
  summary,
}: {
  visible: boolean;
  onClose: () => void;
  /** The form's current values; `amountMinor` is null when the form has no valid amount. */
  draft: Omit<TemplateInput, 'name'>;
  suggestedName: string;
  /** e.g. "Food & Dining · HDFC" */
  summary: string;
}) {
  return (
    <Sheet visible={visible} title="Save as template" onClose={onClose}>
      {visible && <SaveTemplateForm onClose={onClose} draft={draft} suggestedName={suggestedName} summary={summary} />}
    </Sheet>
  );
}

function SaveTemplateForm({
  onClose,
  draft,
  suggestedName,
  summary,
}: {
  onClose: () => void;
  draft: Omit<TemplateInput, 'name'>;
  suggestedName: string;
  summary: string;
}) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const [name, setName] = useState(suggestedName.slice(0, TEMPLATE_NAME_MAX));
  const [withAmount, setWithAmount] = useState(draft.amountMinor !== null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await saveTemplate(db, { ...draft, name, amountMinor: withAmount ? draft.amountMinor : null });
      toast({ message: `Template “${name.trim()}” saved` });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  return (
    <>
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        placeholder="e.g. Chai, Metro, Lunch"
        maxLength={TEMPLATE_NAME_MAX}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={save}
        error={error}
      />
      <View style={[styles.option, { backgroundColor: t.surface, borderColor: t.border }]}>
        <View style={styles.flex}>
          <Text variant="bodyStrong">Include the amount</Text>
          <Text variant="caption" tone="muted">
            {draft.amountMinor === null
              ? 'Enter an amount in the form first to include it.'
              : withAmount
                ? `Tapping it fills in ${compactMoney(money(draft.amountMinor, currency))}; you can change it before saving.`
                : 'You’ll type the amount each time.'}
          </Text>
        </View>
        <Switch
          value={withAmount}
          onValueChange={setWithAmount}
          disabled={draft.amountMinor === null}
          trackColor={{ true: t.primary, false: t.borderStrong }}
          accessibilityLabel="Include the amount"
        />
      </View>
      {summary !== '' && (
        <Text variant="caption" tone="muted">
          Also saves: {summary}
        </Text>
      )}
      <Button title="Save template" icon="zap" onPress={save} loading={saving} disabled={name.trim() === ''} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1 },
});
