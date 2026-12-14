import { usePrivy, useSigners } from '@privy-io/expo';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  GRANT_STATEMENT,
  KEY_INSTRUCTION,
  URL_INSTRUCTION,
  agentKeyIssue,
  agentUrlIssue,
  parseAgentGet,
  parseAgentKey,
  parseAgentRecord,
  parseAgentUrl,
  type AgentRecord,
} from '@/agent';
import { AddressBlock } from '@/components/address-block';
import { PageHeader, SectionHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { fingerprint } from '@/display';
import { errorCode, errorDetail, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { embeddedAddress } from '@/wallets';

export default function AgentScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, getAccessToken } = usePrivy();
  const { addSigners } = useSigners();

  const [agent, setAgent] = useState<AgentRecord | null>(null);
  const [pending, setPending] = useState<AgentRecord | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [keyPaste, setKeyPaste] = useState('');
  const [urlPaste, setUrlPaste] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [keyServer, setKeyServer] = useState<string | null>(null);
  const [urlServer, setUrlServer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<AgentRecord | null>(null);
  pendingRef.current = pending;

  const embedded = user ? embeddedAddress(user.linked_accounts) : null;

  const load = useCallback(async () => {
    if (pendingRef.current) return;
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch('/members/me/agent', token);
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        setLoaded(true);
        return;
      }
      const parsed = parseAgentGet(result.body);
      if (!parsed) {
        setStatus('Could not read agent.');
        setLoaded(true);
        return;
      }
      setAgent(parsed.kind === 'connected' ? parsed.record : null);
      setStatus(null);
      setLoaded(true);
    } catch (cause) {
      setStatus(errorMessage(cause));
      setLoaded(true);
    }
  }, [getAccessToken]);

  useFocusEffect(
    useCallback(() => {
      if (isReady && !user) {
        router.replace('/');
        return;
      }
      void load();
    }, [isReady, user, load, router]),
  );

  async function onConnect() {
    if (busy) return;
    setSubmitted(true);
    setKeyServer(null);
    setUrlServer(null);
    setStatus(null);
    const agentPublicKey = parseAgentKey(keyPaste);
    const endpointUrl = parseAgentUrl(urlPaste);
    if (!agentPublicKey || !endpointUrl) return;
    setBusy(true);
    try {
      const token = await getAccessToken();
      const result = await gatewayFetch('/members/me/agent', token, {
        method: 'POST',
        body: JSON.stringify({ agentPublicKey, endpointUrl }),
      });
      if (result.status !== 200) {
        const detail = errorDetail(result.body);
        if (result.status === 400 && detail?.includes('agentPublicKey')) {
          setKeyServer(detail);
          return;
        }
        if (result.status === 400 && detail?.includes('endpointUrl')) {
          setUrlServer(detail);
          return;
        }
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      const record = parseAgentRecord(result.body);
      if (!record) {
        setStatus('Could not read agent.');
        return;
      }
      setPending(record);
      setKeyPaste('');
      setUrlPaste('');
      setSubmitted(false);
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onGrant() {
    if (busy || !pending || !embedded || !pending.quorumId) return;
    setBusy(true);
    setStatus(null);
    try {
      await addSigners({
        address: embedded,
        signers: [{ signerId: pending.quorumId, policyIds: [] }],
      });
      const token = await getAccessToken();
      const result = await gatewayFetch('/members/me/agent', token);
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      const parsed = parseAgentGet(result.body);
      if (parsed?.kind === 'connected') {
        setAgent(parsed.record);
        setPending(null);
        setStatus(null);
        router.back();
        return;
      }
      setStatus(parsed ? 'Agent is not listed yet.' : 'Could not read agent.');
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const shown = pending ?? agent;
  const connected = agent !== null && pending === null;
  const keyIssue = agentKeyIssue(keyPaste);
  const urlIssue = agentUrlIssue(urlPaste);
  const keyFeedback = (submitted || keyPaste.trim().length > 0 ? keyIssue : null) ?? keyServer;
  const urlFeedback = (submitted || urlPaste.trim().length > 0 ? urlIssue : null) ?? urlServer;

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}>
        <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
          <SessionButton
            kind="text"
            label="Account"
            disabled={false}
            onPress={() => router.back()}
            style={styles.back}
          />
          <PageHeader title="Agent" />
          {!loaded && !status ? (
            <ActivityIndicator color={theme.text} style={styles.centered} />
          ) : (
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              {connected ? (
                <>
                  <SectionHeader title="Connected" />
                  <ThemedText themeColor="textSecondary">Revoke it from the agent detail page.</ThemedText>
                </>
              ) : shown ? (
                <>
                  <SectionHeader title="Grant" />
                  <AddressBlock title="Quorum" detail="Privy key quorum id." value={shown.quorumId ?? 'none'} />
                  <AddressBlock
                    title="Public key"
                    detail={`Fingerprint ${fingerprint(shown.agentPublicKey)}`}
                    value={shown.agentPublicKey}
                  />
                  <AddressBlock title="Endpoint" detail="Delivery URL." value={shown.endpointUrl} />
                  <ThemedText>{GRANT_STATEMENT}</ThemedText>
                  <SessionButton
                    label="Grant"
                    disabled={busy || !embedded || shown.quorumId === null}
                    onPress={() => void onGrant()}
                  />
                </>
              ) : (
                <>
                  <SectionHeader title="Connect" />
                  <View style={styles.field}>
                    <ThemedText type="smallBold">Public key</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {KEY_INSTRUCTION}
                    </ThemedText>
                    <TextInput
                      value={keyPaste}
                      onChangeText={(value) => {
                        setKeyPaste(value);
                        setKeyServer(null);
                      }}
                      placeholder="0x04…"
                      placeholderTextColor={theme.textSecondary}
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!busy}
                      style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
                    />
                    {keyFeedback ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {keyFeedback}
                      </ThemedText>
                    ) : null}
                  </View>
                  <View style={styles.field}>
                    <ThemedText type="smallBold">Endpoint</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary">
                      {URL_INSTRUCTION}
                    </ThemedText>
                    <TextInput
                      value={urlPaste}
                      onChangeText={(value) => {
                        setUrlPaste(value);
                        setUrlServer(null);
                      }}
                      placeholder="https://"
                      placeholderTextColor={theme.textSecondary}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      editable={!busy}
                      style={[styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }]}
                    />
                    {urlFeedback ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {urlFeedback}
                      </ThemedText>
                    ) : null}
                  </View>
                  <SessionButton label="Connect" disabled={busy} onPress={() => void onConnect()} />
                </>
              )}
              {!embedded ? (
                <ThemedText themeColor="textSecondary">Embedded wallet missing</ThemedText>
              ) : null}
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
  field: {
    gap: Spacing.one,
  },
  input: {
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
});
