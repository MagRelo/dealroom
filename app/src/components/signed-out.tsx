import { StyleSheet, TextInput } from 'react-native';

import { PageHeader, SectionHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export function SignedOut({
  email,
  code,
  codeSent,
  busy,
  formError,
  onEmail,
  onCode,
  onSendCode,
  onLogin,
  onReset,
}: {
  email: string;
  code: string;
  codeSent: boolean;
  busy: boolean;
  formError: string | null;
  onEmail: (value: string) => void;
  onCode: (value: string) => void;
  onSendCode: () => void;
  onLogin: () => void;
  onReset: () => void;
}) {
  const theme = useTheme();
  return (
    <>
      <PageHeader title="Sign in" inset={false} />
      <SectionHeader title="Email" />
      <TextInput
        value={email}
        onChangeText={onEmail}
        placeholder="Email"
        placeholderTextColor={theme.textSecondary}
        inputMode="email"
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy && !codeSent}
        style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
      />
      {codeSent ? (
        <>
          <SectionHeader title="Code" />
          <TextInput
            value={code}
            onChangeText={onCode}
            placeholder="Code"
            placeholderTextColor={theme.textSecondary}
            inputMode="numeric"
            autoCorrect={false}
            editable={!busy}
            style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
          />
        </>
      ) : null}
      {formError ? <ThemedText themeColor="textSecondary">{formError}</ThemedText> : null}
      <SessionButton
        label={codeSent ? 'Sign in' : 'Send code'}
        disabled={busy || (codeSent ? code.trim().length === 0 : email.trim().length === 0)}
        onPress={codeSent ? onLogin : onSendCode}
      />
      {codeSent ? (
        <>
          <SessionButton kind="text" label="Send a new code" disabled={busy} onPress={onSendCode} />
          <SessionButton kind="text" label="Use a different email" disabled={busy} onPress={onReset} />
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
