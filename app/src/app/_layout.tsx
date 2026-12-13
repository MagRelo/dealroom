import { PrivyProvider } from '@privy-io/expo';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { MissingPrivyConfig } from '@/components/missing-privy-config';
import { privyPublicConfig } from '@/privy-config';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const privy = privyPublicConfig();
  const theme = (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      {'missing' in privy ? <MissingPrivyConfig names={privy.missing} /> : <AppTabs />}
    </ThemeProvider>
  );
  if ('missing' in privy) return theme;
  return (
    <PrivyProvider appId={privy.appId} clientId={privy.clientId}>
      {theme}
    </PrivyProvider>
  );
}
