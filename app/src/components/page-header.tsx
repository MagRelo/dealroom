import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

export function PageHeader({
  title,
  detail,
  inset = true,
  below,
}: {
  title: string;
  detail?: string;
  inset?: boolean;
  below?: ReactNode;
}) {
  return (
    <View style={[styles.page, !inset && styles.flush]}>
      <ThemedText type="page">{title}</ThemedText>
      {detail ? (
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      ) : null}
      {below ?? null}
    </View>
  );
}

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  if (!action) {
    return (
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.section}>
        {title}
      </ThemedText>
    );
  }
  return (
    <View style={styles.sectionRow}>
      <ThemedText type="smallBold" themeColor="textSecondary">
        {title}
      </ThemedText>
      {action}
    </View>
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
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.two,
    gap: Spacing.two,
  },
});
