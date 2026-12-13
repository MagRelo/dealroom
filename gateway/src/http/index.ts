/**
 * Gateway HTTP. handle() is the whole app: no listening socket.
 * Group, room, score, and agent reads and writes live beside this file.
 * Append stays in log.ts.
 */
import { isPollRoom } from "@dealroom/protocol";
import { resolveActor, type Actor, type SessionSource, type SignerDirectory } from "../auth";
import { type GatewaySigner } from "../gateway-signer";
import { type Queryable, type Sql } from "../log";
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
} from "../poll";
import { type QuorumSource } from "../quorum";
import {
  confirmStrictSend,
  openStrictSend,
  type AuthorizationSource,
  type TransferPreparer,
  type UserOpSigner,
  type UserOpSubmitter,
} from "../strict-send";
import { subscribeStream, type NotifyHub } from "../subscribe";
import { type AddressLookup } from "../webhook-url";
import { connectAgent, deleteAgent, readAgent } from "./agent";
import { addMember, createGroup } from "./groups";
import { listRooms, postMessage, readMessages, roomAccess, roomHead } from "./rooms";
import { recordScore, scoresSummary } from "./scores";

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

const GROUP = "grp_[0-9a-f]{16}";
const POLL = "pol_[0-9a-f]{16}";
const WALLET = "0x[0-9a-fA-F]{40}";

// Compiled once at load. match() runs on every request.
const PATHS = {
  members: new RegExp(`^/groups/(${GROUP})/members$`),
  removal: new RegExp(`^/groups/(${GROUP})/members/(${WALLET})$`),
  polls: new RegExp(`^/groups/(${GROUP})/polls$`),
  ballot: new RegExp(`^/groups/(${GROUP})/polls/(${POLL})/ballots$`),
  pollClose: new RegExp(`^/groups/(${GROUP})/polls/(${POLL})/close$`),
  poll: new RegExp(`^/groups/(${GROUP})/polls/(${POLL})$`),
  tree: new RegExp(`^/groups/(${GROUP})/tree$`),
  treeMember: new RegExp(`^/groups/(${GROUP})/tree/members$`),
  treeRemoval: new RegExp(`^/groups/(${GROUP})/tree/members/(${WALLET})$`),
  confirm: new RegExp(`^/groups/(${GROUP})/rooms/(.+)/strict-send/(snd_[0-9a-f]{16})/confirm$`),
  send: new RegExp(`^/groups/(${GROUP})/rooms/(.+)/strict-send$`),
  room: new RegExp(`^/groups/(${GROUP})/rooms/(.+)/(messages|head|subscribe)$`),
};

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
  if (route.name === "create-group") return replied(await createGroup(sql, actor, body));
  if (route.name === "add-member") return replied(await addMember(sql, actor, route.groupId, body));
  if (route.name === "remove-member") return removeMember(deps, actor, route.groupId, route.wallet);
  if (route.name === "rooms") return replied(await listRooms(sql, actor));
  if (route.name === "revoke") return revokeSigner(deps, actor, body);
  if (route.name === "connect-agent") {
    return replied(await connectAgent(sql, actor, body, deps.quorums, deps.addressLookup));
  }
  if (route.name === "read-agent") return replied(await readAgent(sql, actor, deps.signers));
  if (route.name === "delete-agent") return replied(await deleteAgent(sql, actor, deps.signers));
  if (route.name === "score") return replied(await recordScore(sql, actor, body, deps.gateway?.signer));
  if (route.name === "scores-summary") return replied(await scoresSummary(sql));
  if (route.name === "open-poll") return openPollRoute(deps, actor, route.groupId, body);
  if (route.name === "list-polls") return listPollsRoute(deps, actor, route.groupId);
  if (route.name === "get-poll") return getPollRoute(deps, actor, route.groupId, route.pollId);
  if (route.name === "submit-ballot") return submitBallotRoute(deps, actor, route.groupId, route.pollId, body);
  if (route.name === "close-poll") return closePollRoute(deps, actor, route.groupId, route.pollId);
  if (route.name === "tree-read") return treeReadRoute(deps, actor, route.groupId);
  if (route.name === "tree-add") return treeAddRoute(deps, actor, route.groupId, body);
  if (route.name === "tree-remove") return treeRemoveRoute(deps, actor, route.groupId, route.wallet);
  const access = await roomAccess(sql, route.groupId, route.room, actor.wallet);
  if (access !== "ok") return replied(access);
  if (route.name === "post-message" && isPollRoom(route.room) !== null) {
    return json(403, { error: { code: "forbidden", message: "poll rooms are written by the gateway" } });
  }
  if (route.name === "post-message") {
    return replied(await postMessage(sql, actor, route.groupId, route.room, body, deps.gateway?.signer));
  }
  if (route.name === "head") return replied(await roomHead(sql, route.groupId, route.room));
  if (route.name === "subscribe") return openSubscribe(deps, actor, route.groupId, route.room, url, request);
  if (route.name === "strict-send") return strictSend(deps, actor, route.groupId, route.room, body);
  if (route.name === "confirm-send") {
    return confirmSend(deps, actor, route.groupId, route.room, route.intentId, body);
  }
  return replied(await readMessages(sql, route.groupId, route.room, url));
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
  const members = PATHS.members.exec(pathname);
  if (method === "POST" && members?.[1]) return { name: "add-member", groupId: members[1] };
  const removal = PATHS.removal.exec(pathname);
  if (method === "DELETE" && removal?.[1] && removal[2]) {
    return { name: "remove-member", groupId: removal[1], wallet: removal[2].toLowerCase() };
  }
  const pollOpen = PATHS.polls.exec(pathname);
  if (method === "POST" && pollOpen?.[1]) return { name: "open-poll", groupId: pollOpen[1] };
  if (method === "GET" && pollOpen?.[1]) return { name: "list-polls", groupId: pollOpen[1] };
  const ballot = PATHS.ballot.exec(pathname);
  if (method === "POST" && ballot?.[1] && ballot[2]) {
    return { name: "submit-ballot", groupId: ballot[1], pollId: ballot[2] };
  }
  const pollClose = PATHS.pollClose.exec(pathname);
  if (method === "POST" && pollClose?.[1] && pollClose[2]) {
    return { name: "close-poll", groupId: pollClose[1], pollId: pollClose[2] };
  }
  const poll = PATHS.poll.exec(pathname);
  if (method === "GET" && poll?.[1] && poll[2]) {
    return { name: "get-poll", groupId: poll[1], pollId: poll[2] };
  }
  const tree = PATHS.tree.exec(pathname);
  if (method === "GET" && tree?.[1]) return { name: "tree-read", groupId: tree[1] };
  const treeMember = PATHS.treeMember.exec(pathname);
  if (method === "POST" && treeMember?.[1]) return { name: "tree-add", groupId: treeMember[1] };
  const treeRemoval = PATHS.treeRemoval.exec(pathname);
  if (method === "DELETE" && treeRemoval?.[1] && treeRemoval[2]) {
    return { name: "tree-remove", groupId: treeRemoval[1], wallet: treeRemoval[2].toLowerCase() };
  }
  const confirm = PATHS.confirm.exec(pathname);
  if (method === "POST" && confirm?.[1] && confirm[2] && confirm[3]) {
    return { name: "confirm-send", groupId: confirm[1], room: decodePathRoom(confirm[2]), intentId: confirm[3] };
  }
  const send = PATHS.send.exec(pathname);
  if (method === "POST" && send?.[1] && send[2]) {
    return { name: "strict-send", groupId: send[1], room: decodePathRoom(send[2]) };
  }
  const room = PATHS.room.exec(pathname);
  if (!room?.[1] || !room[2] || !room[3]) return null;
  const roomName = decodePathRoom(room[2]);
  if (room[3] === "messages" && method === "POST") {
    return { name: "post-message", groupId: room[1], room: roomName };
  }
  if (room[3] === "messages" && method === "GET") {
    return { name: "get-messages", groupId: room[1], room: roomName };
  }
  if (room[3] === "head" && method === "GET") return { name: "head", groupId: room[1], room: roomName };
  if (room[3] === "subscribe" && method === "GET") {
    return { name: "subscribe", groupId: room[1], room: roomName };
  }
  return null;
}

/** Node keeps %3A in pathname. Clients encode dm: / poll: colons. */
function decodePathRoom(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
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

function replied(result: { status: number; body: unknown }): Response {
  return json(result.status, result.body);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
