import { getSpeaker } from '@/speaker';

const DEFAULT_ORIGIN = 'http://127.0.0.1:8787';

export type GatewayResponse = {
  status: number;
  body: unknown;
};

/** Simulator origin. A device build can set EXPO_PUBLIC_GATEWAY_ORIGIN. */
export function gatewayOrigin(): string {
  const configured = process.env.EXPO_PUBLIC_GATEWAY_ORIGIN?.trim();
  const origin = configured && configured.length > 0 ? configured : DEFAULT_ORIGIN;
  return origin.replace(/\/$/, '');
}

/**
 * GET or other calls against the gateway. An owner call sends the Privy
 * access token and this install's speaker id. A public call sends neither.
 */
export async function gatewayFetch(path: string, token: string | null): Promise<GatewayResponse> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (token) {
    const speaker = await getSpeaker();
    headers.authorization = `Bearer ${token}`;
    headers['x-dr-signer'] = speaker.id;
  }
  const response = await fetch(`${gatewayOrigin()}${path}`, { headers });
  const body: unknown = await response.json();
  return { status: response.status, body };
}
