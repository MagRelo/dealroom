import { usePrivy, useLoginWithEmail } from '@privy-io/expo';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { gatewayFetch, type GatewayResponse } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { getSpeaker } from '@/speaker';
import { embeddedAddress, memberAddress } from '@/wallets';

type FetchState =
  | { state: 'loading' }
  | { state: 'ready'; result: GatewayResponse }
  | { state: 'error'; message: string };

type SpeakerState =
  | { state: 'loading' }
  | { state: 'ready'; id: string }
  | { state: 'error'; message: string };

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  return 'The request failed.';
}

function errorCode(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null;
  const error = body.error;
  if (typeof error !== 'object' || error === null || !('code' in error)) return null;
  return typeof error.code === 'string' ? error.code : null;
}

function signerOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('signer' in body)) return null;
  return typeof body.signer === 'string' ? body.signer : null;
}

export default function HomeScreen() {
  const theme = useTheme();
  const { isReady, user, error, logout, getAccessToken } = usePrivy();
  const { sendCode, loginWithCode } = useLoginWithEmail();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [speaker, setSpeaker] = useState<SpeakerState | null>(null);
  const [gateway, setGateway] = useState<FetchState | null>(null);
  const [rooms, setRooms] = useState<FetchState | null>(null);

  const userId = user?.id ?? null;
  const getAccessTokenRef = useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  useEffect(() => {
    if (!isReady || !userId) {
      setSpeaker(null);
      setGateway(null);
      setRooms(null);
      return;
    }
    let cancelled = false;
    setSpeaker({ state: 'loading' });
    setGateway({ state: 'loading' });
    setRooms({ state: 'loading' });
    void getSpeaker()
      .then((next) => {
        if (!cancelled) setSpeaker({ state: 'ready', id: next.id });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setSpeaker({ state: 'error', message: errorMessage(cause) });
      });
    void gatewayFetch('/gateway', null)
      .then((result) => {
        if (!cancelled) setGateway({ state: 'ready', result });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setGateway({ state: 'error', message: errorMessage(cause) });
      });
    void (async () => {
      try {
        const token = await getAccessTokenRef.current();
        const result = await gatewayFetch('/rooms', token);
        if (!cancelled) setRooms({ state: 'ready', result });
      } catch (cause) {
        if (!cancelled) setRooms({ state: 'error', message: errorMessage(cause) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, userId]);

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

  async function onLogout() {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await logout();
      setCode('');
      setCodeSent(false);
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const member = user ? memberAddress(user.linked_accounts) : null;
  const embedded = user ? embeddedAddress(user.linked_accounts) : null;

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}>
        <SafeAreaView style={styles.safeArea}>
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled">
            <ThemedText type="subtitle">DealRoom</ThemedText>
            {!isReady ? (
              <ActivityIndicator color={theme.text} />
            ) : user ? (
              <SignedIn
                member={member}
                embedded={embedded}
                speaker={speaker}
                gateway={gateway}
                rooms={rooms}
                busy={busy}
                formError={formError}
                onLogout={() => void onLogout()}
              />
            ) : (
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
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

function SignedOut({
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
      <ThemedText>Sign in with email.</ThemedText>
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
      ) : null}
      {formError ? <ThemedText themeColor="textSecondary">{formError}</ThemedText> : null}
      <SessionButton
        label={codeSent ? 'Sign in' : 'Send code'}
        disabled={busy || (codeSent ? code.trim().length === 0 : email.trim().length === 0)}
        onPress={codeSent ? onLogin : onSendCode}
      />
      {codeSent ? (
        <>
          <Pressable accessibilityRole="button" disabled={busy} onPress={onSendCode}>
            <ThemedText type="small" themeColor="textSecondary">
              Send a new code
            </ThemedText>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} onPress={onReset}>
            <ThemedText type="small" themeColor="textSecondary">
              Use a different email
            </ThemedText>
          </Pressable>
        </>
      ) : null}
    </>
  );
}

function SignedIn({
  member,
  embedded,
  speaker,
  gateway,
  rooms,
  busy,
  formError,
  onLogout,
}: {
  member: string | null;
  embedded: string | null;
  speaker: SpeakerState | null;
  gateway: FetchState | null;
  rooms: FetchState | null;
  busy: boolean;
  formError: string | null;
  onLogout: () => void;
}) {
  return (
    <>
      <AddressBlock
        title="Member"
        detail="This Kernel smart wallet is the member."
        value={member ?? 'Kernel address missing'}
      />
      <AddressBlock
        title="Embedded wallet"
        detail="Later chunks pass this address to addSigners and removeSigners."
        value={embedded ?? 'Embedded wallet missing'}
      />
      <AddressBlock
        title="Speaker"
        detail="This install's P-256 key. Owner calls send it as X-DR-Signer."
        value={speakerLine(speaker)}
      />
      <StatusBlock title="Gateway" fetchState={gateway} line={gatewayLine} loading="Checking the gateway…" />
      <StatusBlock title="Rooms" fetchState={rooms} line={roomsLine} loading="Checking rooms…" />
      {formError ? <ThemedText themeColor="textSecondary">{formError}</ThemedText> : null}
      <SessionButton label="Log out" disabled={busy} onPress={onLogout} />
    </>
  );
}

function AddressBlock({ title, detail, value }: { title: string; detail: string; value: string }) {
  return (
    <ThemedView type="backgroundElement" style={styles.block}>
      <ThemedText type="smallBold">{title}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {detail}
      </ThemedText>
      <ThemedText type="code" selectable>
        {value}
      </ThemedText>
    </ThemedView>
  );
}

function StatusBlock({
  title,
  fetchState,
  line,
  loading,
}: {
  title: string;
  fetchState: FetchState | null;
  line: (result: GatewayResponse) => string;
  loading: string;
}) {
  const theme = useTheme();
  let body = loading;
  if (fetchState?.state === 'error') body = fetchState.message;
  if (fetchState?.state === 'ready') body = line(fetchState.result);
  return (
    <ThemedView type="backgroundElement" style={styles.block}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {fetchState === null || fetchState.state === 'loading' ? (
        <ActivityIndicator color={theme.text} />
      ) : null}
      <ThemedText type="code" selectable>
        {body}
      </ThemedText>
    </ThemedView>
  );
}

function speakerLine(speaker: SpeakerState | null): string {
  if (!speaker || speaker.state === 'loading') return 'Loading speaker…';
  if (speaker.state === 'error') return speaker.message;
  return speaker.id;
}

function gatewayLine(result: GatewayResponse): string {
  const signer = signerOf(result.body);
  if (result.status === 200 && signer) return `200\n${signer}`;
  const code = errorCode(result.body);
  if (result.status === 503 && code === 'not_configured') return '503 not_configured';
  return `${result.status} ${code ?? 'unknown'}`;
}

function roomsLine(result: GatewayResponse): string {
  const count = roomCount(result.body);
  if (result.status === 200 && count !== null) {
    return `200\n${count} ${count === 1 ? 'room' : 'rooms'}`;
  }
  const code = errorCode(result.body);
  return `${result.status} ${code ?? 'unknown'}`;
}

function roomCount(body: unknown): number | null {
  if (typeof body !== 'object' || body === null || !('rooms' in body)) return null;
  return Array.isArray(body.rooms) ? body.rooms.length : null;
}

function SessionButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
          opacity: disabled ? 0.5 : 1,
        },
      ]}>
      <ThemedText type="smallBold">{label}</ThemedText>
    </Pressable>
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
  content: {
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    paddingTop: Spacing.four,
    gap: Spacing.three,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  block: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  button: {
    borderRadius: Spacing.three,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
});
