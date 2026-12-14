const AGENT_KEY = /^0x04[0-9a-f]{128}$/;
const ENDPOINT_MAX = 2048;

export const GRANT_STATEMENT =
  'The key can read and post as the member, and it can ask the gateway to submit the strict send, with no policy.';

export const KEY_INSTRUCTION = 'Uncompressed P-256 public key: 0x04 plus 128 hex characters.';
export const URL_INSTRUCTION =
  'Public https URL. No username, password, or localhost. At most 2048 characters. The gateway also checks that DNS answers are public addresses.';

export type AgentRecord = {
  quorumId: string | null;
  agentPublicKey: string;
  endpointUrl: string;
};

export function parseAgentKey(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!AGENT_KEY.test(trimmed)) return null;
  return trimmed;
}

/** Null when the paste is a valid key. Empty paste is an issue. */
export function agentKeyIssue(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 'Paste the uncompressed P-256 public key.';
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('0x04')) return 'Must start with 0x04.';
  const hex = lower.slice(4);
  if (/[^0-9a-f]/.test(hex)) return 'Use hex characters only after 0x04.';
  if (hex.length !== 128) return `Need 128 hex characters after 0x04 (${hex.length} so far).`;
  return null;
}

export function parseAgentUrl(raw: string): string | null {
  return agentUrlIssue(raw) === null ? raw.trim() : null;
}

/** Null when the paste is a public https URL the phone can check. Empty paste is an issue. DNS stays on the gateway. */
export function agentUrlIssue(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 'Paste a public https URL.';
  if (trimmed.length > ENDPOINT_MAX) return `Must be at most ${ENDPOINT_MAX} characters.`;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return 'Must be a valid URL.';
  }
  if (url.protocol !== 'https:') return 'Must use https.';
  if (url.username !== '' || url.password !== '') return 'Must not include a username or password.';
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host.length === 0) return 'Must include a host.';
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return 'Localhost is not allowed.';
  }
  if (host === '127.0.0.1' || host === '::1' || host.startsWith('127.')) {
    return 'Loopback addresses are not allowed.';
  }
  return null;
}

export function parseAgentRecord(body: unknown): AgentRecord | null {
  if (typeof body !== 'object' || body === null) return null;
  if (!('agentPublicKey' in body) || !('endpointUrl' in body) || !('quorumId' in body)) return null;
  if (typeof body.agentPublicKey !== 'string' || body.agentPublicKey.length === 0) return null;
  if (typeof body.endpointUrl !== 'string' || body.endpointUrl.length === 0) return null;
  if (body.quorumId !== null && typeof body.quorumId !== 'string') return null;
  return {
    quorumId: body.quorumId,
    agentPublicKey: body.agentPublicKey,
    endpointUrl: body.endpointUrl,
  };
}

export function parseAgentGet(
  body: unknown,
): { kind: 'none' } | { kind: 'connected'; record: AgentRecord } | null {
  if (body === null) return { kind: 'none' };
  const record = parseAgentRecord(body);
  if (!record) return null;
  return { kind: 'connected', record };
}
