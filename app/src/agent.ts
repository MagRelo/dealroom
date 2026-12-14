const AGENT_KEY = /^0x04[0-9a-f]{128}$/;

export const GRANT_STATEMENT =
  'The key can read and post as the member, and it can ask the gateway to submit the strict send, with no policy.';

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
