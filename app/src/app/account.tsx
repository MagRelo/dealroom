import { usePrivy, useSigners, type LinkedAccount } from '@privy-io/expo';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAgentGet, type AgentRecord } from '@/agent';
import { parseScoresSummary, scoreForSigner, scoreSummaryLine } from '@/scores';
import { AddressBlock } from '@/components/address-block';
import { PageHeader, SectionHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { fingerprint } from '@/display';
import { errorCode, errorMessage } from '@/errors';
import { gatewayFetch } from '@/gateway';
import { useTheme } from '@/hooks/use-theme';
import { getSpeaker } from '@/speaker';
import { embeddedAddress, memberAddress } from '@/wallets';

type SpeakerState =
  | { state: 'loading' }
  | { state: 'ready'; id: string }
  | { state: 'error'; message: string };

export default function AccountScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, logout, getAccessToken } = usePrivy();
  const { removeSigners } = useSigners();
  const [busy, setBusy] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [speaker, setSpeaker] = useState<SpeakerState | null>(null);
  const [agent, setAgent] = useState<AgentRecord | null>(null);
  const [agentLoaded, setAgentLoaded] = useState(false);
  const [agentScore, setAgentScore] = useState<string | null>(null);

  const userId = user?.id ?? null;
  const member = user ? memberAddress(user.linked_accounts) : null;
  const embedded = user ? embeddedAddress(user.linked_accounts) : null;
  const email = user ? emailOf(user.linked_accounts) : null;

  useEffect(() => {
    if (isReady && !userId) router.replace('/');
  }, [isReady, userId, router]);

  useEffect(() => {
    if (!isReady || !userId) {
      setSpeaker(null);
      return;
    }
    let cancelled = false;
    setSpeaker({ state: 'loading' });
    void getSpeaker()
      .then((next) => {
        if (!cancelled) setSpeaker({ state: 'ready', id: next.id });
      })
      .catch((cause: unknown) => {
        if (!cancelled) setSpeaker({ state: 'error', message: errorMessage(cause) });
      });
    return () => {
      cancelled = true;
    };
  }, [isReady, userId]);

  const loadAgent = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatus('No session');
        setAgentLoaded(true);
        return;
      }
      const result = await gatewayFetch('/members/me/agent', token);
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        setAgentLoaded(true);
        return;
      }
      const parsed = parseAgentGet(result.body);
      if (!parsed) {
        setStatus('Could not read agent.');
        setAgentLoaded(true);
        return;
      }
      const connected = parsed.kind === 'connected' ? parsed.record : null;
      setAgent(connected);
      setAgentScore(connected ? await agentScoreLine(token, connected.agentPublicKey) : null);
      setStatus(null);
      setAgentLoaded(true);
    } catch (cause) {
      setStatus(errorMessage(cause));
      setAgentLoaded(true);
    }
  }, [getAccessToken]);

  useFocusEffect(
    useCallback(() => {
      if (!isReady || !userId) return;
      void loadAgent();
    }, [isReady, userId, loadAgent]),
  );

  async function onLogout() {
    if (busy) return;
    setBusy(true);
    setStatus(null);
    try {
      await logout();
      router.replace('/');
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke(record: AgentRecord) {
    if (busy || !embedded) return;
    setBusy(true);
    setStatus(null);
    try {
      await removeSigners({ address: embedded });
      const token = await getAccessToken();
      const result = await gatewayFetch('/signers/revoke', token, {
        method: 'POST',
        body: JSON.stringify({ signer: record.agentPublicKey }),
      });
      if (result.status === 409 && errorCode(result.body) === 'still_listed') {
        setStatus(`${result.status} still_listed`);
        return;
      }
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        return;
      }
      setAgent(null);
      setAgentScore(null);
      await loadAgent();
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <PageHeader title="Account" />
        <ScrollView contentContainerStyle={styles.content}>
          {!isReady || !user ? (
            <ActivityIndicator color={theme.text} />
          ) : (
            <>
              <SectionHeader title="Profile" />
              <ThemedView type="backgroundElement" style={styles.block}>
                <ThemedText type="smallBold">{email ?? 'Signed in'}</ThemedText>
                <SessionButton
                  kind="text"
                  label={keysOpen ? 'Hide keys' : 'Keys'}
                  disabled={false}
                  onPress={() => setKeysOpen((value) => !value)}
                />
              </ThemedView>
              {keysOpen ? (
                <>
                  <AddressBlock
                    title="Member"
                    detail="This Kernel smart wallet is the member."
                    value={member ?? 'Kernel address missing'}
                  />
                  <AddressBlock
                    title="Embedded wallet"
                    detail="addSigners and removeSigners use this address."
                    value={embedded ?? 'Embedded wallet missing'}
                  />
                  <AddressBlock
                    title="Speaker"
                    detail="This install's P-256 key. Owner calls send it as X-DR-Signer."
                    value={speakerLine(speaker)}
                  />
                </>
              ) : null}
              <SectionHeader title="Agents" />
              {!agentLoaded ? (
                <ActivityIndicator color={theme.text} />
              ) : agent ? (
                <ThemedView type="backgroundElement" style={styles.block}>
                  <ThemedText type="smallBold">{fingerprint(agent.agentPublicKey)}</ThemedText>
                  <ThemedText type="code" selectable>
                    {agent.endpointUrl}
                  </ThemedText>
                  <ThemedText themeColor="textSecondary">{agentScore ?? 'Scores…'}</ThemedText>
                  <SessionButton
                    kind="text"
                    label="Detail"
                    disabled={false}
                    onPress={() =>
                      router.push(`/agents/${encodeURIComponent(agent.agentPublicKey)}`)
                    }
                  />
                  <SessionButton
                    kind="text"
                    label="Revoke"
                    disabled={busy || !embedded}
                    onPress={() => void onRevoke(agent)}
                  />
                </ThemedView>
              ) : (
                <ThemedText themeColor="textSecondary">None yet.</ThemedText>
              )}
              <SessionButton
                kind="text"
                label="Add"
                disabled={false}
                onPress={() => router.push('/agent')}
              />
              {!embedded ? (
                <ThemedText themeColor="textSecondary">Embedded wallet missing</ThemedText>
              ) : null}
              {status ? <ThemedText themeColor="textSecondary">{status}</ThemedText> : null}
              <SessionButton label="Log out" disabled={busy} onPress={() => void onLogout()} />
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

async function agentScoreLine(token: string, signer: string): Promise<string> {
  const result = await gatewayFetch('/scores/summary', token);
  if (result.status !== 200) return 'Scores unavailable';
  const summary = parseScoresSummary(result.body);
  if (!summary) return 'Scores unavailable';
  const bucket = scoreForSigner(summary, signer);
  if (!bucket || bucket.total === 0) return 'No scores yet';
  return scoreSummaryLine(bucket);
}

function emailOf(accounts: readonly LinkedAccount[]): string | null {
  for (const account of accounts) {
    if (account.type === 'email' && account.address.length > 0) return account.address;
  }
  return null;
}

function speakerLine(speaker: SpeakerState | null): string {
  if (!speaker || speaker.state === 'loading') return 'Loading speaker…';
  if (speaker.state === 'error') return speaker.message;
  return speaker.id;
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
