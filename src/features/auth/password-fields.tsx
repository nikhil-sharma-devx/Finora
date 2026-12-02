import { StyleSheet, View } from 'react-native';

import { passwordChecks } from '@/domain/password';
import { Icon } from '@/ui/icon';
import { Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** A new password typed twice, with the rules ticked off as they are met. */
export function NewPasswordFields({
  password,
  confirm,
  onPassword,
  onConfirm,
  label = 'Password',
}: {
  password: string;
  confirm: string;
  onPassword: (v: string) => void;
  onConfirm: (v: string) => void;
  label?: string;
}) {
  const t = useTheme();
  const checks = passwordChecks(password);
  const mismatch = confirm.length > 0 && confirm !== password;
  return (
    <>
      <TextField label={label} value={password} onChangeText={onPassword} placeholder="Create a strong password" secureTextEntry autoComplete="new-password" />
      {password.length > 0 && (
        <View style={styles.rules}>
          {checks.map((c) => (
            <View key={c.id} style={styles.rule}>
              <Icon name={c.ok ? 'circle-check' : 'circle'} size={14} color={c.ok ? t.income : t.textSubtle} />
              <Text variant="caption" tone={c.ok ? undefined : 'muted'}>
                {c.label}
              </Text>
            </View>
          ))}
        </View>
      )}
      <TextField
        label={`Confirm ${label.toLowerCase()}`}
        value={confirm}
        onChangeText={onConfirm}
        placeholder="Type it again"
        secureTextEntry
        autoComplete="new-password"
        error={mismatch ? 'The two passwords don’t match.' : null}
      />
    </>
  );
}

const styles = StyleSheet.create({
  rules: { gap: 4 },
  rule: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
});
