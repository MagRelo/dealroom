import { usePrivy } from '@privy-io/expo';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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
import { parseScoresSummary, type ScoreBucket, type ScoresSummary } from '@/scores';

export default function ScoresScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { isReady, user, getAccessToken } = usePrivy();
  const [summary, setSummary] = useState<ScoresSummary | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const token = await getAccessToken();
      if (!token) {
        setStatus('No session');
        setLoaded(true);
        return;
      }
      const result = await gatewayFetch('/scores/summary', token);
      if (result.status !== 200) {
        setStatus(`${result.status} ${errorCode(result.body) ?? 'unknown'}`);
        setLoaded(true);
        return;
      }
      const parsed = parseScoresSummary(result.body);
      if (!parsed) {
        setStatus('Could not read scores.');
        setLoaded(true);
        return;
      }
      setSummary(parsed);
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
        <PageHeader title="Scores" />
        {!loaded && !status ? (
          <ActivityIndicator color={theme.text} style={styles.centered} />
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            {summary ? (
              <>
                <SectionHeader title="All" />
                <AddressBlock title="Total" detail={averageLine(summary)} value={countsLine(summary)} />
                {summary.byDay.length > 0 ? <SectionHeader title="By day" /> : null}
                {summary.byDay.map((row) => (
                  <AddressBlock
                    key={`${row.day}:${row.targetType}`}
                    title={`${row.day} · ${row.targetType}`}
                    detail={averageLine(row)}
                    value={countsLine(row)}
                  />
                ))}
                {summary.bySigner.length > 0 ? <SectionHeader title="By signer" /> : null}
                {summary.bySigner.map((row) => (
                  <AddressBlock
                    key={row.signer}
                    title={fingerprint(row.signer)}
                    detail={averageLine(row)}
                    value={`${row.signer}\n${countsLine(row)}`}
                  />
                ))}
              </>
            ) : null}
            {status ? <ThemedText themeColor="textSecondary">{status}</ThemedText> : null}
          </ScrollView>
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

function averageLine(bucket: ScoreBucket): string {
  return bucket.average === null ? 'average none' : `average ${bucket.average}`;
}

function countsLine(bucket: ScoreBucket): string {
  return `total ${bucket.total} · -1 ${bucket.byValue['-1']} · 0 ${bucket.byValue['0']} · 1 ${bucket.byValue['1']}`;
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
