/**
 * The member's connected agent: one public key, one quorum, one webhook URL.
 */
import { type Actor, type SignerDirectory } from "../auth";
import { type Queryable, type Sql } from "../log";
import { type QuorumSource } from "../quorum";
import { defaultAddressLookup, webhookUrl, type AddressLookup } from "../webhook-url";

type Database = Sql & Queryable;

export type RouteResult = { status: number; body: unknown };

const AGENT_KEY = /^0x04[0-9a-f]{128}$/;

export async function connectAgent(
  sql: Database,
  actor: Actor,
  body: string,
  quorums: QuorumSource | undefined,
  lookup?: AddressLookup,
): Promise<RouteResult> {
  if (actor.kind !== "owner") return forbidden();
  const parsed = agentBody(body);
  if ("error" in parsed) return { status: 400, body: { error: { code: "invalid_query", message: parsed.error } } };
  const endpointUrl = await webhookUrl(parsed.endpointUrl, lookup ?? defaultAddressLookup);
  if (endpointUrl === null) {
    return { status: 400, body: { error: { code: "invalid_query", message: "endpointUrl must be a public https url" } } };
  }
  const existing = await sql.query<{ wallet: string; agent_public_key: string; endpoint_url: string | null }>(
    `select wallet, agent_public_key, endpoint_url from dr_endpoints where wallet = $1 or agent_public_key = $2`,
    [actor.wallet, parsed.agentPublicKey],
  );
  const mine = existing.rows.find((row) => row.wallet === actor.wallet);
  const other = existing.rows.find((row) => row.agent_public_key === parsed.agentPublicKey && row.wallet !== actor.wallet);
  if (other) return { status: 409, body: { error: { code: "conflict", message: "agent key is already connected" } } };
  if (mine?.endpoint_url) return { status: 409, body: { error: { code: "conflict", message: "this member already has an endpoint" } } };
  if (!quorums) return { status: 503, body: { error: { code: "not_configured", message: "quorum source is not configured" } } };
  if (mine) {
    await sql.query(`update dr_endpoints set endpoint_url = $2 where wallet = $1`, [actor.wallet, endpointUrl]);
    const current = await sql.query<{ quorum_id: string | null; agent_public_key: string }>(
      `select quorum_id, agent_public_key from dr_endpoints where wallet = $1`,
      [actor.wallet],
    );
    return {
      status: 200,
      body: {
        quorumId: current.rows[0]?.quorum_id ?? null,
        agentPublicKey: current.rows[0]?.agent_public_key ?? parsed.agentPublicKey,
        endpointUrl,
      },
    };
  }
  const { quorumId } = await quorums.createKeyQuorum(parsed.agentPublicKey);
  try {
    await sql.query(
      `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
      [actor.wallet, endpointUrl, parsed.agentPublicKey, quorumId],
    );
  } catch (error) {
    if (!isUnique(error)) throw error;
    return { status: 409, body: { error: { code: "conflict", message: "agent key is already connected" } } };
  }
  return {
    status: 200,
    body: {
      quorumId,
      agentPublicKey: parsed.agentPublicKey,
      endpointUrl,
    },
  };
}

export async function readAgent(sql: Database, actor: Actor, signers: SignerDirectory): Promise<RouteResult> {
  if (actor.kind !== "owner") return forbidden();
  const result = await sql.query<{ endpoint_url: string; agent_public_key: string; quorum_id: string | null }>(
    `select endpoint_url, agent_public_key, quorum_id from dr_endpoints where wallet = $1`,
    [actor.wallet],
  );
  const row = result.rows[0];
  if (!row?.endpoint_url) return { status: 200, body: null };
  // The row is a pointer, not the authority. If Privy no longer lists the
  // key, the lookup clears the row and this reads as no agent connected.
  let listed: { wallet: string } | null;
  try {
    listed = await signers.walletForSigner(row.agent_public_key);
  } catch {
    return { status: 503, body: { error: { code: "unavailable", message: "signer lookup failed" } } };
  }
  if (!listed) return { status: 200, body: null };
  return { status: 200, body: { quorumId: row.quorum_id, agentPublicKey: row.agent_public_key, endpointUrl: row.endpoint_url } };
}

export async function deleteAgent(sql: Database, actor: Actor, signers: SignerDirectory): Promise<RouteResult> {
  if (actor.kind !== "owner") return forbidden();
  const found = await sql.query<{ agent_public_key: string; quorum_id: string | null }>(
    `select agent_public_key, quorum_id from dr_endpoints where wallet = $1`,
    [actor.wallet],
  );
  const row = found.rows[0];
  if (!row) return { status: 200, body: { revoked: true } };
  // The owner removes the signer from the Privy quorum first, from the
  // client. The gateway only verifies: it never claims a disconnect Privy
  // still contradicts, and it clears the row when Privy agrees it is gone.
  signers.forgetSigner?.(row.agent_public_key);
  let listed: { wallet: string } | null;
  try {
    listed = await signers.walletForSigner(row.agent_public_key);
  } catch {
    return { status: 503, body: { error: { code: "unavailable", message: "signer lookup failed" } } };
  }
  if (listed) {
    return {
      status: 409,
      body: {
        revoked: false,
        error: { code: "still_listed", message: "agent is still listed in Privy" },
      },
    };
  }
  await sql.query(`delete from dr_endpoints where wallet = $1`, [actor.wallet]);
  return { status: 200, body: { revoked: true } };
}

function forbidden(): RouteResult {
  return { status: 403, body: { error: { code: "forbidden", message: "owner session required" } } };
}

function agentBody(body: string): { agentPublicKey: string; endpointUrl: string } | { error: string } {
  let parsed: { agentPublicKey?: unknown; endpointUrl?: unknown };
  try {
    parsed = JSON.parse(body) as { agentPublicKey?: unknown; endpointUrl?: unknown };
  } catch {
    return { error: "body must be json" };
  }
  if (typeof parsed.agentPublicKey !== "string" || !AGENT_KEY.test(parsed.agentPublicKey.toLowerCase())) {
    return { error: "agentPublicKey must be an uncompressed P-256 key" };
  }
  if (typeof parsed.endpointUrl !== "string" || parsed.endpointUrl.length === 0) {
    return { error: "endpointUrl must be a public https url" };
  }
  return { agentPublicKey: parsed.agentPublicKey.toLowerCase(), endpointUrl: parsed.endpointUrl };
}

function isUnique(error: unknown): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === "23505";
}
