import { usePrivy } from '@privy-io/expo';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PageHeader, SectionHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { fingerprint } from '@/display';
import { errorCode, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { isGroupAdmin, parseMemberWallet, parseRooms } from '@/rooms';
import { memberAddress } from '@/wallets';

export default function GroupMembersScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, getAccessToken } = usePrivy();
  const params = useLocalSearchParams<{ groupId: string }>();
  const groupId = Array.isArray(params.groupId) ? params.groupId[0] : params.groupId;

  const [wallets, setWallets] = useState<string[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);

  const member = user ? memberAddress(user.linked_accounts) : null;

  const load = useCallback(async () => {
    if (!groupId || !member) return;
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch('/rooms', token);
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      const parsed = parseRooms(result.body);
      const main = parsed?.find((item) => item.groupId === groupId && item.room === 'main');
      if (!main || !isGroupAdmin(main.adminWallet, member)) {
        router.back();
        return;
      }
      setWallets(main.members);
      setStatus(null);
    } catch (cause) {
      setStatus(errorMessage(cause));
    }
  }, [groupId, member, getAccessToken, router]);

  useFocusEffect(
    useCallback(() => {
      if (isReady && !user) {
        router.replace('/');
        return;
      }
      void load();
    }, [isReady, user, load, router]),
  );

  async function onAdd() {
    const wallet = parseMemberWallet(paste);
    if (busy || !groupId || !wallet) {
      if (!wallet && paste.trim().length > 0) setStatus('Wallet must be a Kernel address.');
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch(`/groups/${groupId}/members`, token, {
        method: 'POST',
        body: JSON.stringify({ wallet }),
      });
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      setPaste('');
      await load();
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onRemove(wallet: string) {
    if (busy || !groupId) return;
    setBusy(true);
    setStatus(null);
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch(`/groups/${groupId}/members/${wallet}`, token, {
        method: 'DELETE',
      });
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      await load();
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!groupId) {
    return (
      <ThemedView style={styles.container}>
        <ThemedText>Missing dealroom.</ThemedText>
      </ThemedView>
    );
  }

  const self = member?.toLowerCase() ?? null;

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <SessionButton
            kind="text"
            label="Dealroom"
            disabled={false}
            onPress={() => router.back()}
            style={styles.back}
          />
          <PageHeader title="Members" detail={groupId} />
          {wallets === null && !status ? (
            <ActivityIndicator color={theme.text} style={styles.centered} />
          ) : (
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <SectionHeader title="People" />
              {wallets?.map((wallet) => {
                const mine = self !== null && wallet.toLowerCase() === self;
                return (
                  <ThemedView key={wallet} type="backgroundElement" style={styles.block}>
                    <ThemedText type="smallBold">{fingerprint(wallet)}</ThemedText>
                    <ThemedText type="code" selectable>
                      {wallet}
                    </ThemedText>
                    {mine ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        You
                      </ThemedText>
                    ) : (
                      <SessionButton
                        kind="text"
                        label="Remove"
                        disabled={busy}
                        onPress={() => void onRemove(wallet.toLowerCase())}
                      />
                    )}
                  </ThemedView>
                );
              })}
              <SectionHeader title="Add" />
              <TextInput
                value={paste}
                onChangeText={setPaste}
                placeholder="Kernel address"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!busy}
                style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
              />
              <SessionButton
                label="Add"
                disabled={busy || parseMemberWallet(paste) === null}
                onPress={() => void onAdd()}
              />
              {status ? <ThemedText themeColor="textSecondary">{status}</ThemedText> : null}
            </ScrollView>
          )}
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
  centered: {
    flex: 1,
  },
  back: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.one,
  },
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
    paddingTop: Spacing.two,
    gap: Spacing.three,
  },
  block: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
