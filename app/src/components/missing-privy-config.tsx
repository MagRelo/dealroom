import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';

export function MissingPrivyConfig({ names }: { names: readonly string[] }) {
  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ThemedText type="subtitle">Privy configuration</ThemedText>
        <ThemedText>
          Set these in app/.env. They are the public app id and client id. The app secret stays in
          the gateway environment.
        </ThemedText>
        {names.map((name) => (
          <ThemedText key={name} type="code">
            {name}
          </ThemedText>
        ))}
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
    paddingHorizontal: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.three,
    maxWidth: MaxContentWidth,
    gap: Spacing.three,
    justifyContent: 'center',
  },
});
