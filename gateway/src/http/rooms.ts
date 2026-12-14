/**
 * Room list, read, head, and the append adapter.
 * Append itself stays in log.ts. Membership still decides which rooms exist.
 */
import { isPollRoom, roomParties } from "@dealroom/protocol";
import { type Actor } from "../auth";
import { appendMessage, type AppendCode, type Queryable, type Sql } from "../log";

type Database = Sql & Queryable;

export type RouteResult = { status: number; body: unknown };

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

export async function postMessage(
  sql: Database,
  actor: Actor,
  groupId: string,
  room: string,
  body: string,
  reservedSigner?: string,
): Promise<RouteResult> {
  let envelope: unknown;
  try {
    envelope = JSON.parse(body);
  } catch {
    return { status: 400, body: { error: { code: "invalid_envelope", message: "envelope must be json" } } };
  }
  const result = await appendMessage(sql, {
    groupId,
    room,
    envelope,
    actor,
    ...(reservedSigner === undefined ? {} : { reservedSigner }),
  });
  if ("error" in result) return { status: APPEND_STATUS[result.error.code], body: { error: result.error } };
  return { status: 200, body: result };
}

export async function readMessages(sql: Database, groupId: string, room: string, url: URL): Promise<RouteResult> {
  const afterRaw = url.searchParams.get("after");
  const limitRaw = url.searchParams.get("limit");
  const after = afterRaw === null ? 0 : Number(afterRaw);
  const limit = limitRaw === null ? 100 : Number(limitRaw);
  if (!Number.isInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 500) {
    return { status: 400, body: { error: { code: "invalid_query", message: "after and limit are out of range" } } };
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
  return { status: 200, body: { messages, nextAfter } };
}

export async function roomHead(sql: Database, groupId: string, room: string): Promise<RouteResult> {
  const head = await latest(sql, groupId, room);
  if (!head) return { status: 200, body: { seq: null, hash: null } };
  return { status: 200, body: head };
}

export async function listRooms(sql: Database, actor: Actor): Promise<RouteResult> {
    const groups = await sql.query<{ group_id: string; admin_wallet: string; name: string | null }>(
    `select m.group_id, g.admin_wallet, g.name
     from dr_members m
     join dr_groups g on g.group_id = m.group_id
     where m.wallet = $1
     order by m.group_id`,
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
        adminWallet: group.admin_wallet,
        name: group.name,
        head: await latest(sql, group.group_id, room.room),
      });
    }
  }
  return { status: 200, body: { rooms } };
}

export async function latest(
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

export async function roomAccess(
  sql: Database,
  groupId: string,
  room: string,
  wallet: string,
): Promise<RouteResult | "ok"> {
  const member = await sql.query(
    `select 1 from dr_members where group_id = $1 and wallet = $2`,
    [groupId, wallet],
  );
  if (member.rows.length === 0) {
    return { status: 403, body: { error: { code: "not_member", message: "wallet is not a member of the group" } } };
  }
  if (room === "main") return "ok";
  const pollId = isPollRoom(room);
  if (pollId !== null) {
    const poll = await sql.query(`select 1 from dr_polls where group_id = $1 and poll_id = $2`, [groupId, pollId]);
    if (poll.rows.length === 0) {
      return { status: 404, body: { error: { code: "unknown_room", message: "poll not found" } } };
    }
    return "ok";
  }
  const parties = roomParties(room);
  if (parties !== null && parties !== "main" && parties.includes(wallet)) return "ok";
  return { status: 404, body: { error: { code: "unknown_room", message: "room is not writable by this wallet" } } };
}
