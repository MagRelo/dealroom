import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

export function PageHeader({
  title,
  detail,
  inset = true,
}: {
  title: string;
  detail?: string;
  inset?: boolean;
}) {
  return (
    <View style={[styles.page, !inset && styles.flush]}>
      <ThemedText type="page">{title}</ThemedText>
      {detail ? (
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      ) : null}
    </View>
  );
}

export function SectionHeader({ title }: { title: string }) {
  return (
    <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
      {title}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  page: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.one,
  },
  flush: {
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  section: {
    paddingTop: Spacing.two,
  },
});
