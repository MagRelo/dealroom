import { PrivyProvider, usePrivy } from '@privy-io/expo';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { AppNav } from '@/components/app-nav';
import { MissingPrivyConfig } from '@/components/missing-privy-config';
import { ThemedView } from '@/components/themed-view';
import { privyPublicConfig } from '@/privy-config';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const privy = privyPublicConfig();
  const theme = (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      {'missing' in privy ? <MissingPrivyConfig names={privy.missing} /> : <AppShell />}
    </ThemeProvider>
  );
  if ('missing' in privy) return theme;
  return (
    <PrivyProvider appId={privy.appId} clientId={privy.clientId}>
      {theme}
    </PrivyProvider>
  );
}

function AppShell() {
  const pathname = usePathname();
  const { isReady, user } = usePrivy();
  const showNav =
    isReady &&
    Boolean(user) &&
    !pathname.startsWith('/room') &&
    !pathname.startsWith('/group') &&
    !pathname.startsWith('/agent');

  return (
    <ThemedView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="account" />
        <Stack.Screen name="agent" />
        <Stack.Screen name="agents/[signer]" />
        <Stack.Screen name="group/[groupId]" />
        <Stack.Screen name="room/new" />
        <Stack.Screen name="room/[groupId]/[room]" />
      </Stack>
      {showNav ? <AppNav /> : null}
    </ThemedView>
  );
}
