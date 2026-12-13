import { usePathname, useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const ITEMS = [
  { href: '/', label: 'Rooms' },
  { href: '/account', label: 'Account' },
] as const;

export function AppNav() {
  const theme = useTheme();
  const router = useRouter();
  const pathname = usePathname();

  return (
    <SafeAreaView
      edges={['bottom']}
      style={[styles.bar, { borderTopColor: theme.backgroundSelected, backgroundColor: theme.background }]}>
      {ITEMS.map((item) => {
        const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
        return (
          <Pressable
            key={item.href}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => router.replace(item.href)}
            style={({ pressed }) => [
              styles.item,
              { backgroundColor: pressed ? theme.backgroundSelected : theme.background },
            ]}>
            <ThemedText type="smallBold" themeColor="action" style={{ opacity: active ? 1 : 0.55 }}>
              {item.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.three,
  },
});
