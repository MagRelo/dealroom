const appId = process.env.EXPO_PUBLIC_PRIVY_APP_ID?.trim() ?? '';
const clientId = process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID?.trim() ?? '';

export type PrivyPublicConfig =
  | { appId: string; clientId: string }
  | { missing: readonly string[] };

/** Public build config. The app secret stays in the gateway environment. */
export function privyPublicConfig(): PrivyPublicConfig {
  const missing = [
    ...(appId ? [] : ['EXPO_PUBLIC_PRIVY_APP_ID']),
    ...(clientId ? [] : ['EXPO_PUBLIC_PRIVY_CLIENT_ID']),
  ];
  if (missing.length > 0) return { missing };
  return { appId, clientId };
}
