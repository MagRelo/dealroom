import { usePrivy } from '@privy-io/expo';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AddressBlock } from '@/components/address-block';
import { PageHeader, SectionHeader } from '@/components/page-header';
import { SessionButton } from '@/components/session-button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { errorCode, errorMessage, signerOf } from '@/errors';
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

export default function AccountScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, logout } = usePrivy();
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [speaker, setSpeaker] = useState<SpeakerState | null>(null);
  const [gateway, setGateway] = useState<FetchState | null>(null);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (isReady && !userId) router.replace('/');
  }, [isReady, userId, router]);

  useEffect(() => {
    if (!isReady || !userId) {
      setSpeaker(null);
      setGateway(null);
      return;
    }
    let cancelled = false;
    setSpeaker({ state: 'loading' });
    setGateway({ state: 'loading' });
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
    return () => {
      cancelled = true;
    };
  }, [isReady, userId]);

  async function onLogout() {
    if (busy) return;
    setBusy(true);
    setFormError(null);
    try {
      await logout();
      router.replace('/');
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
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <PageHeader title="Account" />
        <ScrollView contentContainerStyle={styles.content}>
          {!isReady || !user ? (
            <ActivityIndicator color={theme.text} />
          ) : (
            <>
              <SectionHeader title="Session" />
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
              <AddressBlock title="Gateway" detail="GET /gateway" value={gatewayLine(gateway)} />
              <View style={styles.links}>
                <SessionButton
                  kind="text"
                  label="Agent"
                  disabled={false}
                  onPress={() => router.push('/agent')}
                />
                <SessionButton
                  kind="text"
                  label="Scores"
                  disabled={false}
                  onPress={() => router.push('/scores')}
                />
              </View>
              {formError ? <ThemedText themeColor="textSecondary">{formError}</ThemedText> : null}
              <SessionButton label="Log out" disabled={busy} onPress={() => void onLogout()} />
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function speakerLine(speaker: SpeakerState | null): string {
  if (!speaker || speaker.state === 'loading') return 'Loading speaker…';
  if (speaker.state === 'error') return speaker.message;
  return speaker.id;
}

function gatewayLine(gateway: FetchState | null): string {
  if (!gateway || gateway.state === 'loading') return 'Checking the gateway…';
  if (gateway.state === 'error') return gateway.message;
  const signer = signerOf(gateway.result.body);
  if (gateway.result.status === 200 && signer) return `200\n${signer}`;
  const code = errorCode(gateway.result.body);
  if (gateway.result.status === 503 && code === 'not_configured') return '503 not_configured';
  return `${gateway.result.status} ${code ?? 'unknown'}`;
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
  links: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
});
