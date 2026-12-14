import { usePrivy } from '@privy-io/expo';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { rememberAdminGroup } from '@/admin-groups';
import { PageHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { errorCode, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { parseCreatedGroup } from '@/rooms';
import { memberAddress } from '@/wallets';

const NAME_MAX = 80;

export default function NewRoomScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, getAccessToken } = usePrivy();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const member = user ? memberAddress(user.linked_accounts) : null;

  useEffect(() => {
    if (isReady && !userId) router.replace('/');
  }, [isReady, userId, router]);

  async function onCreate() {
    const nextName = name.trim();
    if (busy || !member || nextName.length === 0) return;
    setBusy(true);
    setFormError(null);
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch('/groups', token, {
        method: 'POST',
        body: JSON.stringify({ name: nextName }),
      });
      const created = result.status === 200 ? parseCreatedGroup(result.body) : null;
      if (!created) {
        setFormError(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      await rememberAdminGroup(created.adminWallet, created.groupId);
      router.back();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <SessionButton kind="text" label="Back" disabled={false} onPress={() => router.back()} style={styles.back} />
          <PageHeader title="Add dealroom" />
          <View style={styles.form}>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Dealroom name"
              placeholderTextColor={theme.textSecondary}
              editable={!busy}
              maxLength={NAME_MAX}
              style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
            />
            <SessionButton
              label="Create dealroom"
              disabled={busy || !member || name.trim().length === 0}
              onPress={() => void onCreate()}
            />
            {formError ? <ThemedText themeColor="textSecondary">{formError}</ThemedText> : null}
            {!member ? <ThemedText themeColor="textSecondary">Kernel address missing</ThemedText> : null}
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    width: '100%',
  },
  back: {
    marginHorizontal: Spacing.four,
    marginTop: Spacing.two,
  },
  form: {
    paddingHorizontal: Spacing.four,
    gap: Spacing.two,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
