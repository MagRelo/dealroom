import { useLoginWithEmail, usePrivy } from '@privy-io/expo';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { rememberAdminGroup } from '@/admin-groups';
import { PageHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { SignedOut } from '@/components/signed-out';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { roomLabel } from '@/display';
import { errorCode, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { isGroupAdmin, parseCreatedGroup, parseRooms, type RoomListItem } from '@/rooms';
import { memberAddress } from '@/wallets';

export default function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, error, getAccessToken } = usePrivy();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [rooms, setRooms] = useState<RoomListItem[] | null>(null);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const userId = user?.id ?? null;
  const member = user ? memberAddress(user.linked_accounts) : null;

  const loadRooms = useCallback(async () => {
    if (!userId) {
      setRooms(null);
      setRoomsError(null);
      return;
    }
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch('/rooms', token);
      const parsed = result.status === 200 ? parseRooms(result.body) : null;
      if (parsed) {
        setRooms(parsed);
        setRoomsError(null);
        return;
      }
      setRooms(null);
      setRoomsError(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
    } catch (cause) {
      setRooms(null);
      setRoomsError(errorMessage(cause));
    }
  }, [userId, getAccessToken]);

  useFocusEffect(
    useCallback(() => {
      void loadRooms();
    }, [loadRooms]),
  );

  async function onSendCode() {
    const nextEmail = email.trim();
    if (!nextEmail || busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await sendCode({ email: nextEmail });
      setEmail(nextEmail);
      setCodeSent(true);
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onLogin() {
    const nextCode = code.trim();
    if (!nextCode || busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await loginWithCode({ code: nextCode, email: email.trim() });
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onCreateGroup() {
    if (busy || !member) return;
    setBusy(true);
    setFormError(null);
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch('/groups', token, { method: 'POST', body: '{}' });
      const created = result.status === 200 ? parseCreatedGroup(result.body) : null;
      if (!created) {
        setFormError(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      await rememberAdminGroup(created.adminWallet, created.groupId);
      await loadRooms();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onRefresh() {
    setRefreshing(true);
    try {
      await loadRooms();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={user ? ['top'] : ['top', 'bottom']}>
          {!isReady ? (
            <ActivityIndicator color={theme.text} style={styles.centered} />
          ) : user ? (
            <>
              <PageHeader title="Rooms" />
              <ScrollView
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
                refreshControl={
                  <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
                }>
              {roomsError ? <ThemedText themeColor="textSecondary">{roomsError}</ThemedText> : null}
              {formError ? <ThemedText themeColor="textSecondary">{formError}</ThemedText> : null}
              {rooms === null && !roomsError ? (
                <ActivityIndicator color={theme.text} />
              ) : rooms && rooms.length === 0 ? (
                <ThemedText themeColor="textSecondary">No rooms yet. Create a group.</ThemedText>
              ) : (
                rooms?.map((item) => (
                  <ThemedView
                    key={`${item.groupId}:${item.room}`}
                    type="backgroundElement"
                    style={styles.block}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        router.push(`/room/${item.groupId}/${encodeURIComponent(item.room)}`)
                      }
                      style={({ pressed }) => [
                        { opacity: pressed ? 0.7 : 1, gap: Spacing.one },
                      ]}>
                      <ThemedText type="smallBold" themeColor="action">
                        {roomLabel(item.room, member)}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {item.groupId} · {item.kind}
                        {isGroupAdmin(item.adminWallet, member) ? ' · Admin' : ''}
                      </ThemedText>
                      <ThemedText type="code">
                        {item.head ? `seq ${item.head.seq}` : 'empty'}
                      </ThemedText>
                    </Pressable>
                    {item.kind === 'group' && isGroupAdmin(item.adminWallet, member) ? (
                      <SessionButton
                        kind="text"
                        label="Members"
                        disabled={false}
                        onPress={() => router.push(`/group/${item.groupId}`)}
                      />
                    ) : null}
                  </ThemedView>
                ))
              )}
              <SessionButton
                label="Create group"
                disabled={busy || !member}
                onPress={() => void onCreateGroup()}
              />
              {!member ? (
                <ThemedText themeColor="textSecondary">Kernel address missing</ThemedText>
              ) : null}
              </ScrollView>
            </>
          ) : (
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              <SignedOut
                email={email}
                code={code}
                codeSent={codeSent}
                busy={busy}
                formError={formError ?? (error ? errorMessage(error) : null)}
                onEmail={setEmail}
                onCode={setCode}
                onSendCode={() => void onSendCode()}
                onLogin={() => void onLogin()}
                onReset={() => {
                  setCode('');
                  setCodeSent(false);
                  setFormError(null);
                }}
              />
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
});
