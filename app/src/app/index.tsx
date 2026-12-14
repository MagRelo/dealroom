import { useLoginWithEmail, usePrivy } from '@privy-io/expo';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PageHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { SignedOut } from '@/components/signed-out';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { groupRoomTitle } from '@/display';
import { errorCode, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { isGroupAdmin, parseRooms, roomsForHome, type RoomKind, type RoomListItem } from '@/rooms';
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
              <PageHeader
                title="Dealrooms"
                below={
                  <SessionButton
                    kind="text"
                    label="Add dealroom"
                    disabled={false}
                    onPress={() => router.push('/room/new')}
                    style={styles.add}
                  />
                }
              />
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
              ) : rooms && roomsForHome(rooms).length === 0 ? (
                <ThemedText themeColor="textSecondary">No dealrooms yet. Create a dealroom.</ThemedText>
              ) : (
                roomsForHome(rooms ?? []).map((item) => (
                  <ThemedView
                    key={`${item.groupId}:${item.room}`}
                    type="backgroundElement"
                    style={styles.block}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={roomListLabel(item, member)}
                      onPress={() =>
                        router.push(`/room/${item.groupId}/${encodeURIComponent(item.room)}`)
                      }
                      style={({ pressed }) => [
                        styles.room,
                        { opacity: pressed ? 0.7 : 1 },
                      ]}>
                      <SymbolView
                        name={roomIcon(item.kind)}
                        size={24}
                        tintColor={theme.action}
                      />
                      <View style={styles.roomText}>
                        <ThemedText themeColor="action" style={styles.roomTitle}>
                          {groupRoomTitle(item.name, item.room, member)}
                        </ThemedText>
                        {isGroupAdmin(item.adminWallet, member) ? (
                          <ThemedText type="small" themeColor="textSecondary">
                            Admin
                          </ThemedText>
                        ) : null}
                      </View>
                    </Pressable>
                  </ThemedView>
                ))
              )}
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

function roomIcon(kind: RoomKind) {
  if (kind === 'direct') return { ios: 'person.fill', android: 'person', web: 'person' } as const;
  if (kind === 'poll') return { ios: 'chart.bar.fill', android: 'poll', web: 'poll' } as const;
  return { ios: 'person.3.fill', android: 'groups', web: 'groups' } as const;
}

function roomListLabel(item: RoomListItem, member: string | null): string {
  const name = groupRoomTitle(item.name, item.room, member);
  const kind = item.kind === 'group' ? 'dealroom' : item.kind;
  return `${name}, ${kind}`;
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
  room: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  roomText: {
    flex: 1,
    gap: Spacing.one,
  },
  roomTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: 700,
  },
  add: {
    paddingVertical: 0,
    alignSelf: 'flex-start',
  },
});
