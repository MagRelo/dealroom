/**
 * Group create and member add. Removal goes through the poll tree.
 */
import { getAddress } from "viem";
import { type Actor } from "../auth";
import { type Queryable, type Sql } from "../log";

type Database = Sql & Queryable;

export type RouteResult = { status: number; body: unknown };

export async function createGroup(sql: Database, actor: Actor, body: string): Promise<RouteResult> {
  if (actor.kind !== "owner") return forbidden();
  const parsed = optionalObject(body);
  if (!parsed.ok) return { status: 400, body: { error: { code: "invalid_query", message: parsed.message } } };
  if (parsed.value.name !== undefined && typeof parsed.value.name !== "string") {
    return { status: 400, body: { error: { code: "invalid_query", message: "name must be a string" } } };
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
  return { status: 200, body: { groupId, adminWallet: actor.wallet } };
}

export async function addMember(sql: Database, actor: Actor, groupId: string, body: string): Promise<RouteResult> {
  if (actor.kind !== "owner") return forbidden();
  let wallet: string;
  try {
    const parsed = JSON.parse(body) as { wallet?: unknown };
    if (typeof parsed.wallet !== "string") throw new Error("wallet must be an address");
    wallet = getAddress(parsed.wallet).toLowerCase();
  } catch {
    return { status: 400, body: { error: { code: "invalid_query", message: "wallet must be an address" } } };
  }
  const admin = await adminOf(sql, groupId);
  if (admin === null) return { status: 404, body: { error: { code: "unknown_group", message: "group not found" } } };
  if (admin !== actor.wallet) return { status: 403, body: { error: { code: "forbidden", message: "admin required" } } };
  await sql.query(
    `insert into dr_members (group_id, wallet) values ($1, $2) on conflict do nothing`,
    [groupId, wallet],
  );
  return { status: 200, body: { groupId, wallet } };
}

export async function adminOf(sql: Database, groupId: string): Promise<string | null> {
  const result = await sql.query<{ admin_wallet: string }>(
    `select admin_wallet from dr_groups where group_id = $1`,
    [groupId],
  );
  return result.rows[0]?.admin_wallet ?? null;
}

export function newGroupId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `grp_${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function forbidden(): RouteResult {
  return { status: 403, body: { error: { code: "forbidden", message: "owner session required" } } };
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
