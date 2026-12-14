import { usePrivy, useSigners } from '@privy-io/expo';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { parseAgentGet, type AgentRecord } from '@/agent';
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
import { embeddedAddress } from '@/wallets';
import {
  parseScoresSummary,
  scoreAverageLine,
  scoreCountsLine,
  scoreForSigner,
  type ScoreBucket,
} from '@/scores';

export default function AgentDetailScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, getAccessToken } = usePrivy();
  const { removeSigners } = useSigners();
  const params = useLocalSearchParams<{ signer: string }>();
  const signer = decodeURIComponent(Array.isArray(params.signer) ? (params.signer[0] ?? '') : (params.signer ?? ''));
  const embedded = user ? embeddedAddress(user.linked_accounts) : null;

  const [agent, setAgent] = useState<AgentRecord | null>(null);
  const [bucket, setBucket] = useState<ScoreBucket | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (signer.length === 0) {
      setStatus('Missing agent.');
      setLoaded(true);
      return;
    }
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatus('No session');
        setLoaded(true);
        return;
      }
      const agentPage = await gatewayFetch('/members/me/agent', token);
      if (agentPage.status !== 200) {
        setStatus(`${agentPage.status} ${errorCode(agentPage.body) ?? 'unknown'}`);
        setLoaded(true);
        return;
      }
      const parsed = parseAgentGet(agentPage.body);
      if (!parsed) {
        setStatus('Could not read agent.');
        setLoaded(true);
        return;
      }
      const connected = parsed.kind === 'connected' ? parsed.record : null;
      if (!connected || connected.agentPublicKey.toLowerCase() !== signer.toLowerCase()) {
        setAgent(null);
        setBucket(null);
        setStatus('This key is not your agent.');
        setLoaded(true);
        return;
      }
      const scores = await gatewayFetch('/scores/summary', token);
      if (scores.status !== 200) {
        setAgent(connected);
        setBucket(null);
        setStatus(`${scores.status} ${errorCode(scores.body) ?? 'unknown'}`);
        setLoaded(true);
        return;
      }
      const summary = parseScoresSummary(scores.body);
      if (!summary) {
        setAgent(connected);
        setBucket(null);
        setStatus('Could not read scores.');
        setLoaded(true);
        return;
      }
      setAgent(connected);
      setBucket(scoreForSigner(summary, connected.agentPublicKey));
      setStatus(null);
      setLoaded(true);
    } catch (cause) {
      setStatus(errorMessage(cause));
      setLoaded(true);
    }
  }, [getAccessToken, signer]);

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
      router.back();
    } catch (cause) {
      setStatus(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      if (isReady && !user) {
        router.replace('/');
        return;
      }
      void load();
    }, [isReady, user, load, router]),
  );

  const scored = bucket && bucket.total > 0 ? bucket : null;

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <SessionButton
          kind="text"
          label="Account"
          disabled={false}
          onPress={() => router.back()}
          style={styles.back}
        />
        <PageHeader title={signer.length > 0 ? fingerprint(signer) : 'Agent'} detail="Agent" />
        {!loaded && !status ? (
          <ActivityIndicator color={theme.text} style={styles.centered} />
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {agent ? (
              <>
                <SectionHeader title="Agent" />
                <AddressBlock title="Endpoint" detail="Where this agent is called." value={agent.endpointUrl} />
                <AddressBlock
                  title="Key"
                  detail="This signer is the agent acting with your wallet."
                  value={agent.agentPublicKey}
                />
                <SectionHeader title="Scores" />
                {scored ? (
                  <AddressBlock title="Actions" detail={scoreAverageLine(scored)} value={scoreCountsLine(scored)} />
                ) : (
                  <ThemedText themeColor="textSecondary">No scores yet.</ThemedText>
                )}
              </>
            ) : null}
            {status ? <ThemedText themeColor="textSecondary">{status}</ThemedText> : null}
            {agent ? (
              <>
                {!embedded ? (
                  <ThemedText themeColor="textSecondary">Embedded wallet missing</ThemedText>
                ) : null}
                <SessionButton
                  label="Revoke"
                  disabled={busy || !embedded}
                  onPress={() => void onRevoke(agent)}
                />
              </>
            ) : null}
          </ScrollView>
        )}
      </SafeAreaView>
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
});
