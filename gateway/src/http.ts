/**
 * Gateway HTTP. handle() is the whole app: no listening socket.
 * Group and room reads live here. Append stays in log.ts.
 */
import { isPollRoom, roomParties } from "@dealroom/protocol";
import { defaultAddressLookup, publicEndpointUrl, type AddressLookup } from "./endpoint-url";
import { getAddress } from "viem";
import { resolveActor, type Actor, type SessionSource, type SignerDirectory } from "./auth";
import { type GatewaySigner } from "./gateway-signer";
import { appendMessage, type AppendCode, type Queryable, type Sql } from "./log";
import {
  closePoll,
  getPoll,
  listPolls,
  openPoll,
  removeGroupMember,
  submitBallot,
  treeAdd,
  treeRead,
  treeRemove,
} from "./poll";
import { type QuorumSource } from "./quorum";
import {
  confirmStrictSend,
  openStrictSend,
  type AuthorizationSource,
  type TransferPreparer,
  type UserOpSigner,
  type UserOpSubmitter,
} from "./strict-send";
import { subscribeStream, type NotifyHub } from "./subscribe";

export type Database = Sql & Queryable;

export type HttpDeps = {
  sql: Database;
  sessions: SessionSource;
  signers: SignerDirectory;
  hub?: NotifyHub;
  quorums?: QuorumSource;
  preparer?: TransferPreparer;
  authorization?: AuthorizationSource;
  userOpSigner?: UserOpSigner;
  submitter?: UserOpSubmitter;
  gateway?: GatewaySigner;
  now?: () => number;
  pingMs?: number;
  addressLookup?: AddressLookup;
};

const APPEND_STATUS: Record<AppendCode, number> = {
  invalid_envelope: 400,
  missing_sig: 400,
  invalid_sig: 400,
  wrong_signer: 403,
  reserved_signer: 403,
  not_member: 403,
  unknown_room: 404,
  seq_gap: 409,
  prev_mismatch: 409,
  body_too_large: 413,
  duplicate_seq: 409,
  duplicate_hash: 409,
};

const GROUP = "grp_[0-9a-f]{16}";
const POLL = "pol_[0-9a-f]{16}";

type Route =
  | { name: "create-group" }
  | { name: "add-member"; groupId: string }
  | { name: "remove-member"; groupId: string; wallet: string }
  | { name: "post-message"; groupId: string; room: string }
  | { name: "get-messages"; groupId: string; room: string }
  | { name: "head"; groupId: string; room: string }
  | { name: "subscribe"; groupId: string; room: string }
  | { name: "strict-send"; groupId: string; room: string }
  | { name: "confirm-send"; groupId: string; room: string; intentId: string }
  | { name: "revoke" }
  | { name: "connect-agent" }
  | { name: "read-agent" }
  | { name: "delete-agent" }
  | { name: "score" }
  | { name: "scores-summary" }
  | { name: "rooms" }
  | { name: "open-poll"; groupId: string }
  | { name: "list-polls"; groupId: string }
  | { name: "get-poll"; groupId: string; pollId: string }
  | { name: "submit-ballot"; groupId: string; pollId: string }
  | { name: "close-poll"; groupId: string; pollId: string }
  | { name: "tree-read"; groupId: string }
  | { name: "tree-add"; groupId: string }
  | { name: "tree-remove"; groupId: string; wallet: string };

export async function handle(request: Request, deps: HttpDeps): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/gateway") return gatewaySpeaker(deps);
  const body = await request.text();
  const path = url.pathname + url.search;
  const resolved = await resolveActor(deps.sql, {
    method: request.method,
    path,
    body,
    header: (name) => request.headers.get(name),
    sessions: deps.sessions,
    signers: deps.signers,
    now: deps.now ? deps.now() : Math.floor(Date.now() / 1000),
  });
  if ("error" in resolved) {
    const status = resolved.error.code === "unavailable" ? 503 : 401;
    return json(status, { error: resolved.error });
  }

  const route = match(request.method, url.pathname);
  if (!route) return json(404, { error: { code: "unknown_room", message: "not found" } });
  return dispatch(deps, resolved.actor, route, body, url, request);
}

async function dispatch(
  deps: HttpDeps,
  actor: Actor,
  route: Route,
  body: string,
  url: URL,
  request: Request,
): Promise<Response> {
  const sql = deps.sql;
  if (route.name === "create-group") return createGroup(sql, actor, body);
  if (route.name === "add-member") return addMember(sql, actor, route.groupId, body);
  if (route.name === "remove-member") return removeMember(deps, actor, route.groupId, route.wallet);
  if (route.name === "rooms") return listRooms(sql, actor);
  if (route.name === "revoke") return revokeSigner(deps, actor, body);
  if (route.name === "connect-agent") return connectAgent(deps, actor, body);
  if (route.name === "read-agent") return readAgent(deps, actor);
  if (route.name === "delete-agent") return deleteAgent(deps, actor);
  if (route.name === "score") return recordScore(deps, actor, body);
  if (route.name === "scores-summary") return scoresSummary(sql);
  if (route.name === "open-poll") return openPollRoute(deps, actor, route.groupId, body);
  if (route.name === "list-polls") return listPollsRoute(deps, actor, route.groupId);
  if (route.name === "get-poll") return getPollRoute(deps, actor, route.groupId, route.pollId);
  if (route.name === "submit-ballot") return submitBallotRoute(deps, actor, route.groupId, route.pollId, body);
  if (route.name === "close-poll") return closePollRoute(deps, actor, route.groupId, route.pollId);
  if (route.name === "tree-read") return treeReadRoute(deps, actor, route.groupId);
  if (route.name === "tree-add") return treeAddRoute(deps, actor, route.groupId, body);
  if (route.name === "tree-remove") return treeRemoveRoute(deps, actor, route.groupId, route.wallet);
  const access = await roomAccess(sql, route.groupId, route.room, actor.wallet);
  if (access !== "ok") return access;
  if (route.name === "post-message" && isPollRoom(route.room) !== null) {
    return json(403, { error: { code: "forbidden", message: "poll rooms are written by the gateway" } });
  }
  if (route.name === "post-message") return postMessage(deps, actor, route.groupId, route.room, body);
  if (route.name === "head") return roomHead(sql, route.groupId, route.room);
  if (route.name === "subscribe") return openSubscribe(deps, actor, route.groupId, route.room, url, request);
  if (route.name === "strict-send") return strictSend(deps, actor, route.groupId, route.room, body);
  if (route.name === "confirm-send") {
    return confirmSend(deps, actor, route.groupId, route.room, route.intentId, body);
  }
  return readMessages(sql, route.groupId, route.room, url);
}

function match(method: string, pathname: string): Route | null {
  if (method === "GET" && pathname === "/rooms") return { name: "rooms" };
  if (method === "POST" && pathname === "/signers/revoke") return { name: "revoke" };
  if (pathname === "/members/me/agent" && method === "POST") return { name: "connect-agent" };
  if (pathname === "/members/me/agent" && method === "GET") return { name: "read-agent" };
  if (pathname === "/members/me/agent" && method === "DELETE") return { name: "delete-agent" };
  if (method === "POST" && pathname === "/scores") return { name: "score" };
  if (method === "GET" && pathname === "/scores/summary") return { name: "scores-summary" };
  if (method === "POST" && pathname === "/groups") return { name: "create-group" };
  const members = new RegExp(`^/groups/(${GROUP})/members$`).exec(pathname);
  if (method === "POST" && members?.[1]) return { name: "add-member", groupId: members[1] };
  const removal = new RegExp(`^/groups/(${GROUP})/members/(0x[0-9a-fA-F]{40})$`).exec(pathname);
  if (method === "DELETE" && removal?.[1] && removal[2]) {
    return { name: "remove-member", groupId: removal[1], wallet: removal[2].toLowerCase() };
  }
  const pollOpen = new RegExp(`^/groups/(${GROUP})/polls$`).exec(pathname);
  if (method === "POST" && pollOpen?.[1]) return { name: "open-poll", groupId: pollOpen[1] };
  if (method === "GET" && pollOpen?.[1]) return { name: "list-polls", groupId: pollOpen[1] };
  const ballot = new RegExp(`^/groups/(${GROUP})/polls/(${POLL})/ballots$`).exec(pathname);
  if (method === "POST" && ballot?.[1] && ballot[2]) {
    return { name: "submit-ballot", groupId: ballot[1], pollId: ballot[2] };
  }
  const pollClose = new RegExp(`^/groups/(${GROUP})/polls/(${POLL})/close$`).exec(pathname);
  if (method === "POST" && pollClose?.[1] && pollClose[2]) {
    return { name: "close-poll", groupId: pollClose[1], pollId: pollClose[2] };
  }
  const poll = new RegExp(`^/groups/(${GROUP})/polls/(${POLL})$`).exec(pathname);
  if (method === "GET" && poll?.[1] && poll[2]) {
    return { name: "get-poll", groupId: poll[1], pollId: poll[2] };
  }
  const tree = new RegExp(`^/groups/(${GROUP})/tree$`).exec(pathname);
  if (method === "GET" && tree?.[1]) return { name: "tree-read", groupId: tree[1] };
  const treeMember = new RegExp(`^/groups/(${GROUP})/tree/members$`).exec(pathname);
  if (method === "POST" && treeMember?.[1]) return { name: "tree-add", groupId: treeMember[1] };
  const treeRemoval = new RegExp(`^/groups/(${GROUP})/tree/members/(0x[0-9a-fA-F]{40})$`).exec(pathname);
  if (method === "DELETE" && treeRemoval?.[1] && treeRemoval[2]) {
    return { name: "tree-remove", groupId: treeRemoval[1], wallet: treeRemoval[2].toLowerCase() };
  }
  const confirm = new RegExp(`^/groups/(${GROUP})/rooms/(.+)/strict-send/(snd_[0-9a-f]{16})/confirm$`).exec(pathname);
  if (method === "POST" && confirm?.[1] && confirm[2] && confirm[3]) {
    return { name: "confirm-send", groupId: confirm[1], room: confirm[2], intentId: confirm[3] };
  }
  const send = new RegExp(`^/groups/(${GROUP})/rooms/(.+)/strict-send$`).exec(pathname);
  if (method === "POST" && send?.[1] && send[2]) return { name: "strict-send", groupId: send[1], room: send[2] };
  const room = new RegExp(`^/groups/(${GROUP})/rooms/(.+)/(messages|head|subscribe)$`).exec(pathname);
  if (!room?.[1] || !room[2] || !room[3]) return null;
  if (room[3] === "messages" && method === "POST") {
    return { name: "post-message", groupId: room[1], room: room[2] };
  }
  if (room[3] === "messages" && method === "GET") {
    return { name: "get-messages", groupId: room[1], room: room[2] };
  }
  if (room[3] === "head" && method === "GET") return { name: "head", groupId: room[1], room: room[2] };
  if (room[3] === "subscribe" && method === "GET") {
    return { name: "subscribe", groupId: room[1], room: room[2] };
  }
  return null;
}

async function createGroup(sql: Database, actor: Actor, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const parsed = optionalObject(body);
  if (!parsed.ok) return json(400, { error: { code: "invalid_query", message: parsed.message } });
  if (parsed.value.name !== undefined && typeof parsed.value.name !== "string") {
    return json(400, { error: { code: "invalid_query", message: "name must be a string" } });
  }
  const groupId = newGroupId();
  const name = typeof parsed.value.name === "string" ? parsed.value.name : null;
  await sql.transaction(async (tx) => {
    await tx.query(`insert into dr_groups (group_id, admin_wallet, name) values ($1, $2, $3)`, [
      groupId,
      actor.wallet,
      name,
    ]);
    await tx.query(`insert into dr_members (group_id, wallet) values ($1, $2)`, [groupId, actor.wallet]);
  });
  return json(200, { groupId, adminWallet: actor.wallet });
}

async function addMember(sql: Database, actor: Actor, groupId: string, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  let wallet: string;
  try {
    const parsed = JSON.parse(body) as { wallet?: unknown };
    if (typeof parsed.wallet !== "string") throw new Error("wallet must be an address");
    wallet = getAddress(parsed.wallet).toLowerCase();
  } catch {
    return json(400, { error: { code: "invalid_query", message: "wallet must be an address" } });
  }
  const admin = await adminOf(sql, groupId);
  if (admin === null) return json(404, { error: { code: "unknown_group", message: "group not found" } });
  if (admin !== actor.wallet) return json(403, { error: { code: "forbidden", message: "admin required" } });
  await sql.query(
    `insert into dr_members (group_id, wallet) values ($1, $2) on conflict do nothing`,
    [groupId, wallet],
  );
  return json(200, { groupId, wallet });
}

async function removeMember(deps: HttpDeps, actor: Actor, groupId: string, wallet: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await removeGroupMember(deps.sql, {
    groupId,
    wallet: actor.wallet,
    memberWallet: wallet,
    now: pollNow(deps),
    ...pollGateway(deps),
    ...(deps.signers.forgetSigner === undefined ? {} : { forgetSigner: deps.signers.forgetSigner }),
  });
  return json(result.status, result.body);
}

function gatewaySpeaker(deps: HttpDeps): Response {
  if (!deps.gateway) return json(503, { error: { code: "not_configured", message: "gateway signer is not configured" } });
  return json(200, { signer: deps.gateway.signer });
}

async function postMessage(
  deps: HttpDeps,
  actor: Actor,
  groupId: string,
  room: string,
  body: string,
): Promise<Response> {
  let envelope: unknown;
  try {
    envelope = JSON.parse(body);
  } catch {
    return json(400, { error: { code: "invalid_envelope", message: "envelope must be json" } });
  }
  const result = await appendMessage(deps.sql, {
    groupId,
    room,
    envelope,
    actor,
    ...(deps.gateway === undefined ? {} : { reservedSigner: deps.gateway.signer }),
  });
  if ("error" in result) return json(APPEND_STATUS[result.error.code], { error: result.error });
  return json(200, result);
}

async function readMessages(sql: Database, groupId: string, room: string, url: URL): Promise<Response> {
  const afterRaw = url.searchParams.get("after");
  const limitRaw = url.searchParams.get("limit");
  const after = afterRaw === null ? 0 : Number(afterRaw);
  const limit = limitRaw === null ? 100 : Number(limitRaw);
  if (!Number.isInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 500) {
    return json(400, { error: { code: "invalid_query", message: "after and limit are out of range" } });
  }
  const result = await sql.query<{ seq: number | string; hash: string; envelope: unknown }>(
    `select seq, encode(hash, 'hex') as hash, envelope
     from dr_messages
     where group_id = $1 and room = $2 and seq > $3
     order by seq asc
     limit $4`,
    [groupId, room, after, limit],
  );
  const messages = result.rows.map((row) => ({
    seq: Number(row.seq),
    hash: `0x${row.hash}`,
    envelope: typeof row.envelope === "string" ? JSON.parse(row.envelope) : row.envelope,
  }));
  const nextAfter = messages.length === 0 ? after : messages[messages.length - 1]!.seq;
  return json(200, { messages, nextAfter });
}

async function strictSend(
  deps: HttpDeps,
  actor: Actor,
  groupId: string,
  room: string,
  body: string,
): Promise<Response> {
  const result = await openStrictSend(deps.sql, {
    groupId,
    room,
    wallet: actor.wallet,
    signer: actor.signer,
    body,
    now: deps.now ? deps.now() : Math.floor(Date.now() / 1000),
    ...(deps.preparer === undefined ? {} : { preparer: deps.preparer }),
    ...(deps.authorization === undefined ? {} : { authorization: deps.authorization }),
  });
  return json(result.status, result.body);
}

async function confirmSend(
  deps: HttpDeps,
  actor: Actor,
  groupId: string,
  room: string,
  intentId: string,
  body: string,
): Promise<Response> {
  const result = await confirmStrictSend(deps.sql, {
    groupId,
    room,
    intentId,
    wallet: actor.wallet,
    signer: actor.signer,
    kind: actor.kind,
    body,
    now: deps.now ? deps.now() : Math.floor(Date.now() / 1000),
    ...(deps.userOpSigner === undefined ? {} : { userOpSigner: deps.userOpSigner }),
    ...(deps.submitter === undefined ? {} : { submitter: deps.submitter }),
  });
  return json(result.status, result.body);
}

function pollNow(deps: HttpDeps): number {
  return deps.now ? deps.now() : Math.floor(Date.now() / 1000);
}

function pollGateway(deps: HttpDeps): { gateway?: GatewaySigner } {
  return deps.gateway === undefined ? {} : { gateway: deps.gateway };
}

async function openPollRoute(deps: HttpDeps, actor: Actor, groupId: string, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await openPoll(deps.sql, {
    groupId,
    wallet: actor.wallet,
    body,
    now: pollNow(deps),
    ...pollGateway(deps),
  });
  return json(result.status, result.body);
}

async function listPollsRoute(deps: HttpDeps, actor: Actor, groupId: string): Promise<Response> {
  const result = await listPolls(deps.sql, { groupId, wallet: actor.wallet });
  return json(result.status, result.body);
}

async function getPollRoute(deps: HttpDeps, actor: Actor, groupId: string, pollId: string): Promise<Response> {
  const result = await getPoll(deps.sql, { groupId, pollId, wallet: actor.wallet });
  return json(result.status, result.body);
}

async function submitBallotRoute(
  deps: HttpDeps,
  actor: Actor,
  groupId: string,
  pollId: string,
  body: string,
): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await submitBallot(deps.sql, {
    groupId,
    pollId,
    body,
    now: pollNow(deps),
    ...pollGateway(deps),
  });
  return json(result.status, result.body);
}

async function closePollRoute(deps: HttpDeps, actor: Actor, groupId: string, pollId: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await closePoll(deps.sql, {
    groupId,
    pollId,
    wallet: actor.wallet,
    now: pollNow(deps),
    ...pollGateway(deps),
  });
  return json(result.status, result.body);
}

async function treeReadRoute(deps: HttpDeps, actor: Actor, groupId: string): Promise<Response> {
  const result = await treeRead(deps.sql, { groupId, wallet: actor.wallet });
  return json(result.status, result.body);
}

async function treeAddRoute(deps: HttpDeps, actor: Actor, groupId: string, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await treeAdd(deps.sql, {
    groupId,
    wallet: actor.wallet,
    body,
    now: pollNow(deps),
    ...pollGateway(deps),
  });
  return json(result.status, result.body);
}

async function treeRemoveRoute(deps: HttpDeps, actor: Actor, groupId: string, wallet: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await treeRemove(deps.sql, {
    groupId,
    wallet: actor.wallet,
    memberWallet: wallet,
    now: pollNow(deps),
    ...pollGateway(deps),
  });
  return json(result.status, result.body);
}

async function openSubscribe(
  deps: HttpDeps,
  actor: Actor,
  groupId: string,
  room: string,
  url: URL,
  request: Request,
): Promise<Response> {
  if (!deps.hub) return json(500, { error: { code: "internal", message: "subscribe is not listening" } });
  const after = cursor(request.headers.get("last-event-id") ?? url.searchParams.get("after"));
  if (after === "bad") return json(400, { error: { code: "invalid_query", message: "after is out of range" } });
  return subscribeStream({
    sql: deps.sql,
    hub: deps.hub,
    signers: deps.signers,
    actor,
    groupId,
    room,
    after,
    ...(deps.pingMs === undefined ? {} : { pingMs: deps.pingMs }),
  });
}

function cursor(raw: string | null): number | "bad" {
  if (raw === null) return 0;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) return "bad";
  return value;
}

const AGENT_KEY = /^0x04[0-9a-f]{128}$/;

async function connectAgent(deps: HttpDeps, actor: Actor, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const parsed = agentBody(body);
  if ("error" in parsed) return json(400, { error: { code: "invalid_query", message: parsed.error } });
  const endpointUrl = await publicEndpointUrl(parsed.endpointUrl, deps.addressLookup ?? defaultAddressLookup);
  if (endpointUrl === null) return json(400, { error: { code: "invalid_query", message: "endpointUrl must be a public https url" } });
  const existing = await deps.sql.query<{ wallet: string; agent_public_key: string; endpoint_url: string | null }>(
    `select wallet, agent_public_key, endpoint_url from dr_endpoints where wallet = $1 or agent_public_key = $2`,
    [actor.wallet, parsed.agentPublicKey],
  );
  const mine = existing.rows.find((row) => row.wallet === actor.wallet);
  const other = existing.rows.find((row) => row.agent_public_key === parsed.agentPublicKey && row.wallet !== actor.wallet);
  if (other) return json(409, { error: { code: "conflict", message: "agent key is already connected" } });
  if (mine?.endpoint_url) return json(409, { error: { code: "conflict", message: "this member already has an endpoint" } });
  if (!deps.quorums) return json(503, { error: { code: "not_configured", message: "quorum source is not configured" } });
  if (mine) {
    await deps.sql.query(`update dr_endpoints set endpoint_url = $2 where wallet = $1`, [actor.wallet, endpointUrl]);
    const current = await deps.sql.query<{ quorum_id: string | null; agent_public_key: string }>(
      `select quorum_id, agent_public_key from dr_endpoints where wallet = $1`,
      [actor.wallet],
    );
    return json(200, {
      quorumId: current.rows[0]?.quorum_id ?? null,
      agentPublicKey: current.rows[0]?.agent_public_key ?? parsed.agentPublicKey,
      endpointUrl,
    });
  }
  const { quorumId } = await deps.quorums.createKeyQuorum(parsed.agentPublicKey);
  try {
    await deps.sql.query(
      `insert into dr_endpoints (wallet, endpoint_url, agent_public_key, quorum_id) values ($1, $2, $3, $4)`,
      [actor.wallet, endpointUrl, parsed.agentPublicKey, quorumId],
    );
  } catch (error) {
    if (!isUnique(error)) throw error;
    return json(409, { error: { code: "conflict", message: "agent key is already connected" } });
  }
  return json(200, {
    quorumId,
    agentPublicKey: parsed.agentPublicKey,
    endpointUrl,
  });
}

async function readAgent(deps: HttpDeps, actor: Actor): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const result = await deps.sql.query<{ endpoint_url: string; agent_public_key: string; quorum_id: string | null }>(
    `select endpoint_url, agent_public_key, quorum_id from dr_endpoints where wallet = $1`,
    [actor.wallet],
  );
  const row = result.rows[0];
  if (!row?.endpoint_url) return json(200, null);
  // The row is a pointer, not the authority. If Privy no longer lists the
  // key, the lookup clears the row and this reads as no agent connected.
  let listed: { wallet: string } | null;
  try {
    listed = await deps.signers.walletForSigner(row.agent_public_key);
  } catch {
    return json(503, { error: { code: "unavailable", message: "signer lookup failed" } });
  }
  if (!listed) return json(200, null);
  return json(200, { quorumId: row.quorum_id, agentPublicKey: row.agent_public_key, endpointUrl: row.endpoint_url });
}

async function deleteAgent(deps: HttpDeps, actor: Actor): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  const found = await deps.sql.query<{ agent_public_key: string; quorum_id: string | null }>(
    `select agent_public_key, quorum_id from dr_endpoints where wallet = $1`,
    [actor.wallet],
  );
  const row = found.rows[0];
  if (!row) return json(200, { revoked: true });
  // The owner removes the signer from the Privy quorum first, from the
  // client. The gateway only verifies: it never claims a disconnect Privy
  // still contradicts, and it clears the row when Privy agrees it is gone.
  deps.signers.forgetSigner?.(row.agent_public_key);
  let listed: { wallet: string } | null;
  try {
    listed = await deps.signers.walletForSigner(row.agent_public_key);
  } catch {
    return json(503, { error: { code: "unavailable", message: "signer lookup failed" } });
  }
  if (listed) {
    return json(409, {
      revoked: false,
      error: { code: "still_listed", message: "agent is still listed in Privy" },
    });
  }
  await deps.sql.query(`delete from dr_endpoints where wallet = $1`, [actor.wallet]);
  return json(200, { revoked: true });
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

/**
 * Verify + reconcile + report. The gateway never removes a signer: the
 * owner removes it from the Privy quorum first, from the client. This call
 * drops the cached answer, checks Privy (the source of truth), notifies
 * only when Privy agrees the key is gone, and says plainly when it is not.
 */
async function revokeSigner(deps: HttpDeps, actor: Actor, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  let signer: string;
  try {
    const parsed = JSON.parse(body) as { signer?: unknown };
    if (typeof parsed.signer !== "string" || parsed.signer.length === 0) throw new Error("signer required");
    signer = parsed.signer;
  } catch {
    return json(400, { error: { code: "invalid_query", message: "signer is required" } });
  }
  deps.signers.forgetSigner?.(signer);
  let listed: { wallet: string } | null;
  try {
    listed = await deps.signers.walletForSigner(signer);
  } catch {
    return json(503, { error: { code: "unavailable", message: "signer lookup failed" } });
  }
  if (!listed) {
    await deps.sql.query(`select pg_notify('dr_revoke', $1)`, [JSON.stringify({ signer })]);
    return json(200, { revoked: true, signer });
  }
  return json(409, {
    revoked: false,
    signer,
    error: { code: "still_listed", message: "signer is still listed in Privy" },
  });
}

async function roomHead(sql: Database, groupId: string, room: string): Promise<Response> {
  const head = await latest(sql, groupId, room);
  if (!head) return json(200, { seq: null, hash: null });
  return json(200, head);
}

async function listRooms(sql: Database, actor: Actor): Promise<Response> {
  const groups = await sql.query<{ group_id: string }>(
    `select group_id from dr_members where wallet = $1 order by group_id`,
    [actor.wallet],
  );
  const rooms = [];
  for (const group of groups.rows) {
    const members = await sql.query<{ wallet: string }>(
      `select wallet from dr_members where group_id = $1 order by wallet`,
      [group.group_id],
    );
    const wallets = members.rows.map((row) => row.wallet);
    const named: { room: string; kind: "group" | "direct" | "poll"; members: string[] }[] = [
      { room: "main", kind: "group", members: wallets },
    ];
    for (const wallet of wallets) {
      if (wallet === actor.wallet) continue;
      const [left, right] = [actor.wallet, wallet].sort();
      named.push({ room: `dm:${left}:${right}`, kind: "direct", members: [left, right] });
    }
    const polls = await sql.query<{ poll_id: string }>(
      `select poll_id from dr_polls where group_id = $1 order by created_at asc`,
      [group.group_id],
    );
    for (const poll of polls.rows) {
      named.push({ room: `poll:${poll.poll_id}`, kind: "poll", members: wallets });
    }
    for (const room of named) {
      rooms.push({
        groupId: group.group_id,
        room: room.room,
        kind: room.kind,
        members: room.members,
        head: await latest(sql, group.group_id, room.room),
      });
    }
  }
  return json(200, { rooms });
}

async function latest(
  sql: Database,
  groupId: string,
  room: string,
): Promise<{ seq: number; hash: string } | null> {
  const result = await sql.query<{ seq: number | string; hash: string }>(
    `select seq, encode(hash, 'hex') as hash
     from dr_messages
     where group_id = $1 and room = $2
     order by seq desc
     limit 1`,
    [groupId, room],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { seq: Number(row.seq), hash: `0x${row.hash}` };
}

async function roomAccess(
  sql: Database,
  groupId: string,
  room: string,
  wallet: string,
): Promise<Response | "ok"> {
  const member = await sql.query(
    `select 1 from dr_members where group_id = $1 and wallet = $2`,
    [groupId, wallet],
  );
  if (member.rows.length === 0) {
    return json(403, { error: { code: "not_member", message: "wallet is not a member of the group" } });
  }
  if (room === "main") return "ok";
  const pollId = isPollRoom(room);
  if (pollId !== null) {
    const poll = await sql.query(`select 1 from dr_polls where group_id = $1 and poll_id = $2`, [groupId, pollId]);
    if (poll.rows.length === 0) {
      return json(404, { error: { code: "unknown_room", message: "poll not found" } });
    }
    return "ok";
  }
  const parties = roomParties(room);
  if (parties !== null && parties !== "main" && parties.includes(wallet)) return "ok";
  return json(404, { error: { code: "unknown_room", message: "room is not writable by this wallet" } });
}

async function adminOf(sql: Database, groupId: string): Promise<string | null> {
  const result = await sql.query<{ admin_wallet: string }>(
    `select admin_wallet from dr_groups where group_id = $1`,
    [groupId],
  );
  return result.rows[0]?.admin_wallet ?? null;
}

// Feedback words are short by nature; the message text cap is 2000.
const WORDS_MAX = 2000;

async function recordScore(deps: HttpDeps, actor: Actor, body: string): Promise<Response> {
  if (actor.kind !== "owner") return json(403, { error: { code: "forbidden", message: "owner session required" } });
  let value: unknown;
  try {
    value = JSON.parse(body) as unknown;
  } catch {
    return json(400, { error: { code: "invalid_query", message: "body must be json" } });
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return json(400, { error: { code: "invalid_query", message: "body must be an object" } });
  }
  const record = value as {
    score?: unknown;
    signer?: unknown;
    room?: unknown;
    signerSeq?: unknown;
    summaryId?: unknown;
    words?: unknown;
  };
  if (record.score !== -1 && record.score !== 0 && record.score !== 1) {
    return json(400, { error: { code: "invalid_query", message: "score must be -1, 0, or 1" } });
  }
  if (record.words !== undefined && record.words !== null && typeof record.words !== "string") {
    return json(400, { error: { code: "invalid_query", message: "words must be a string" } });
  }
  if (typeof record.words === "string" && record.words.length > WORDS_MAX) {
    return json(400, { error: { code: "invalid_query", message: `words must be at most ${WORDS_MAX} characters` } });
  }
  if (record.summaryId !== undefined && record.summaryId !== null && typeof record.summaryId !== "string") {
    return json(400, { error: { code: "invalid_query", message: "summaryId must be a string" } });
  }
  if (typeof record.summaryId === "string" && (record.summaryId.length === 0 || record.summaryId.length > 200)) {
    return json(400, { error: { code: "invalid_query", message: "summaryId must be a non-empty string of at most 200 characters" } });
  }
  const cited = [record.signer, record.room, record.signerSeq].filter((item) => item !== undefined && item !== null);
  if (cited.length !== 0 && cited.length !== 3) {
    return json(400, { error: { code: "invalid_query", message: "score citation must include signer, room, and signerSeq" } });
  }
  let signer: string | null = null;
  let room: string | null = null;
  let signerSeq: number | null = null;
  if (cited.length === 3) {
    if (typeof record.signer !== "string" || record.signer.length === 0) {
      return json(400, { error: { code: "invalid_query", message: "signer must be a string" } });
    }
    if (typeof record.room !== "string" || record.room.length === 0) {
      return json(400, { error: { code: "invalid_query", message: "room must be a string" } });
    }
    if (typeof record.signerSeq !== "number" || !Number.isInteger(record.signerSeq) || record.signerSeq < 1) {
      return json(400, { error: { code: "invalid_query", message: "signerSeq must be an integer >= 1" } });
    }
    signer = record.signer;
    room = record.room;
    signerSeq = record.signerSeq;
    if (deps.gateway && signer.toLowerCase() === deps.gateway.signer.toLowerCase()) {
      return json(400, { error: { code: "invalid_query", message: "gateway receipts are not scored" } });
    }
  }
  const summaryId = typeof record.summaryId === "string" ? record.summaryId : null;
  if (cited.length === 3 && summaryId !== null) {
    return json(400, { error: { code: "invalid_query", message: "a score cites a summary or one action, not both" } });
  }
  // One tap is one row, as before: a second score for the same target is a
  // second row, not an update. The target is what the aggregates group by.
  const targetType = cited.length === 3 ? "action" : "summary";
  const targetId = cited.length === 3 ? `${signer}:${room}:${signerSeq}` : summaryId;
  const words = typeof record.words === "string" ? record.words : null;
  const inserted = await deps.sql.query<{ id: number | string }>(
    `insert into dr_scores (reviewer_id, score, signer, room, signer_seq, target_type, target_id, words) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [actor.wallet, record.score, signer, room, signerSeq, targetType, targetId, words],
  );
  const id = inserted.rows[0]?.id;
  if (id === undefined) throw new Error("insert did not return id");
  return json(200, { ok: true, id: Number(id) });
}

type ScoreBucket = {
  total: number;
  average: number | null;
  byValue: { "-1": number; "0": number; "1": number };
};

type ScoreAggregateRow = {
  total: number | string;
  average: number | string | null;
  neg: number | string;
  zero: number | string;
  pos: number | string;
};

/**
 * The read-back for the supervision score. Any authenticated member reads
 * it — the agent needs its own scores to learn, and the aggregates carry no
 * words. Days are UTC calendar days. Label is derived, not stored: -1 bad,
 * 0 neutral, 1 good.
 */
async function scoresSummary(sql: Database): Promise<Response> {
  const totals = await sql.query<ScoreAggregateRow>(
    `select count(*)::int as total,
            avg(score)::float as average,
            count(*) filter (where score = -1)::int as neg,
            count(*) filter (where score = 0)::int as zero,
            count(*) filter (where score = 1)::int as pos
       from dr_scores`,
  );
  const days = await sql.query<ScoreAggregateRow & { day: string; target_type: string }>(
    `select to_char(date_trunc('day', created_at at time zone 'UTC'), 'YYYY-MM-DD') as day,
            target_type,
            count(*)::int as total,
            avg(score)::float as average,
            count(*) filter (where score = -1)::int as neg,
            count(*) filter (where score = 0)::int as zero,
            count(*) filter (where score = 1)::int as pos
       from dr_scores
      group by 1, 2
      order by 1, 2`,
  );
  const signers = await sql.query<ScoreAggregateRow & { signer: string }>(
    `select signer,
            count(*)::int as total,
            avg(score)::float as average,
            count(*) filter (where score = -1)::int as neg,
            count(*) filter (where score = 0)::int as zero,
            count(*) filter (where score = 1)::int as pos
       from dr_scores
      where signer is not null
      group by 1
      order by total desc, signer asc`,
  );
  const bucket = (row: ScoreAggregateRow): ScoreBucket => ({
    total: Number(row.total),
    average: row.average === null ? null : Number(row.average),
    byValue: { "-1": Number(row.neg), "0": Number(row.zero), "1": Number(row.pos) },
  });
  const total = totals.rows[0] ?? { total: 0, average: null, neg: 0, zero: 0, pos: 0 };
  return json(200, {
    ok: true,
    ...bucket(total),
    byDay: days.rows.map((row) => ({ day: row.day, targetType: row.target_type, ...bucket(row) })),
    bySigner: signers.rows.map((row) => ({ signer: row.signer, ...bucket(row) })),
  });
}

function optionalObject(body: string): { ok: true; value: { name?: unknown } } | { ok: false; message: string } {
  if (body.trim() === "") return { ok: true, value: {} };
  try {
    const value = JSON.parse(body) as unknown;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, message: "body must be an object" };
    }
    return { ok: true, value: value as { name?: unknown } };
  } catch {
    return { ok: false, message: "body must be json" };
  }
}

function newGroupId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `grp_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
