import { fetch as expoFetch } from 'expo/fetch';

import { getSpeaker } from '@/speaker';

const DEFAULT_ORIGIN = 'http://127.0.0.1:8787';

export type GatewayResponse = {
  status: number;
  body: unknown;
};

export type GatewayFetchInit = {
  method?: string;
  body?: string;
};

/** Simulator origin. A device build can set EXPO_PUBLIC_GATEWAY_ORIGIN. */
export function gatewayOrigin(): string {
  const configured = process.env.EXPO_PUBLIC_GATEWAY_ORIGIN?.trim();
  const origin = configured && configured.length > 0 ? configured : DEFAULT_ORIGIN;
  return origin.replace(/\/$/, '');
}

/**
 * JSON calls against the gateway. An owner call sends the Privy access token
 * and this install's speaker id. A public call sends neither.
 */
export async function gatewayFetch(
  path: string,
  token: string | null,
  init?: GatewayFetchInit,
): Promise<GatewayResponse> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (init?.body !== undefined) headers['content-type'] = 'application/json';
  if (token) {
    const speaker = await getSpeaker();
    headers.authorization = `Bearer ${token}`;
    headers['x-dr-signer'] = speaker.id;
  }
  const response = await fetch(`${gatewayOrigin()}${path}`, {
    method: init?.method ?? 'GET',
    headers,
    ...(init?.body !== undefined ? { body: init.body } : {}),
  });
  const body: unknown = await response.json();
  return { status: response.status, body };
}

/**
 * Live subscribe. Do not json() the body. Read the stream as events arrive.
 */
export async function gatewaySubscribe(
  path: string,
  token: string,
  input: { after: number; signal?: AbortSignal },
): Promise<Response> {
  const speaker = await getSpeaker();
  return expoFetch(`${gatewayOrigin()}${path}`, {
    headers: {
      accept: 'text/event-stream',
      authorization: `Bearer ${token}`,
      'x-dr-signer': speaker.id,
      'Last-Event-ID': String(input.after),
    },
    signal: input.signal,
  });
}
