/**
 * Live room stream. A notification only wakes a subscriber; the rows are
 * read from the table. Revoke arrives as a dr_revoke payload, not a direct call.
 */
import { type Actor, type SignerDirectory } from "./auth";
import { type Queryable } from "./log";
import { isUpstreamFailure } from "./privy-member";

const BATCH = 500;
export const PING_MS = 25_000;

export type Listener = {
  listen(channel: string, onPayload: (payload: string) => void): Promise<(() => Promise<void> | void) | void>;
  onReconnect?(callback: () => void): void;
};

type Sub = {
  groupId: string;
  room: string;
  signer: string;
  wallet?: string;
  wake: () => void;
  revoke: () => void;
  remove?: () => void;
};

export class NotifyHub {
  private readonly rooms = new Map<string, Set<Sub>>();
  private readonly signers = new Map<string, Set<Sub>>();
  private readonly stops: Array<() => Promise<void> | void> = [];

  constructor(private listener: Listener) {}

  async start(): Promise<void> {
    await this.keep("dr", (payload) => {
      const note = parse(payload);
      const groupId = note?.g;
      const room = note?.r;
      if (typeof groupId !== "string" || typeof room !== "string") return;
      this.wakeRoom(groupId, room);
    });
    await this.keep("dr_revoke", (payload) => {
      const signer = parse(payload)?.signer;
      if (typeof signer !== "string") return;
      const set = this.signers.get(signer);
      if (!set) return;
      for (const sub of [...set]) sub.revoke();
    });
    await this.keep("dr_member", (payload) => {
      const note = parse(payload);
      if (typeof note?.wallet !== "string" || typeof note.groupId !== "string") return;
      for (const set of this.signers.values()) {
        for (const sub of [...set]) {
          if (sub.wallet === note.wallet && sub.groupId === note.groupId) sub.remove?.();
        }
      }
    });
    this.listener.onReconnect?.(() => {
      for (const set of this.rooms.values()) {
        for (const sub of [...set]) sub.wake();
      }
    });
  }

  async stop(): Promise<void> {
    const stops = this.stops.splice(0);
    for (const stop of stops) await stop();
  }

  private async keep(channel: string, onPayload: (payload: string) => void): Promise<void> {
    const stop = await this.listener.listen(channel, onPayload);
    if (typeof stop === "function") this.stops.push(stop);
  }

  subscribe(input: {
    groupId: string;
    room: string;
    signer: string;
    wallet?: string;
    wake: () => void;
    revoke: () => void;
    remove?: () => void;
  }): () => void {
    const sub: Sub = { ...input };
    const room = bucket(this.rooms, roomKey(sub.groupId, sub.room));
    const signers = bucket(this.signers, sub.signer);
    room.add(sub);
    signers.add(sub);
    return () => {
      room.delete(sub);
      if (room.size === 0) this.rooms.delete(roomKey(sub.groupId, sub.room));
      signers.delete(sub);
      if (signers.size === 0) this.signers.delete(sub.signer);
    };
  }

  private wakeRoom(groupId: string, room: string): void {
    const set = this.rooms.get(roomKey(groupId, room));
    if (!set) return;
    for (const sub of [...set]) sub.wake();
  }
}

function bucket<T>(map: Map<string, Set<T>>, key: string): Set<T> {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  return set;
}

function roomKey(groupId: string, room: string): string {
  return `${groupId}/${room}`;
}

export function subscribeStream(input: {
  sql: Queryable;
  hub: NotifyHub;
  signers: SignerDirectory;
  actor: Actor;
  groupId: string;
  room: string;
  after: number;
  pingMs?: number;
}): Response {
  const pingMs = input.pingMs ?? PING_MS;
  const gate = new Gate();
  let stopped = false;
  const drop = input.hub.subscribe({
    groupId: input.groupId,
    room: input.room,
    signer: input.actor.signer,
    wallet: input.actor.wallet,
    wake: () => gate.wake(),
    revoke: () => gate.revoke(),
    remove: () => gate.remove(),
  });
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const write = (text: string) => {
        if (!stopped) controller.enqueue(encoder.encode(text));
      };
      try {
        let cursor = input.after;
        while (!stopped) {
          const member = await input.sql.query(
            `select 1 from dr_members where group_id = $1 and wallet = $2`,
            [input.groupId, input.actor.wallet],
          );
          if (member.rows.length === 0) {
            write(removed(input.actor.wallet));
            break;
          }
          if (input.actor.kind === "agent") {
            let listed: { wallet: string } | null;
            try {
              listed = await input.signers.walletForSigner(input.actor.signer);
            } catch (error) {
              // A failed read is not a revoke. Wait, then check the signer again.
              if (!isUpstreamFailure(error)) throw error;
              const reason = await pause(pingMs, gate);
              if (stopped) break;
              if (reason === "revoke") {
                write(revoked(input.actor.signer));
                break;
              }
              if (reason === "remove") {
                write(removed(input.actor.wallet));
                break;
              }
              if (reason === "ping") write(": ping\n\n");
              continue;
            }
            if (!listed || listed.wallet.toLowerCase() !== input.actor.wallet) {
              write(revoked(input.actor.signer));
              break;
            }
          }
          const batch = await input.sql.query<{ seq: number | string; envelope: unknown }>(
            `select seq, envelope from dr_messages
             where group_id = $1 and room = $2 and seq > $3
             order by seq asc
             limit $4`,
            [input.groupId, input.room, cursor, BATCH],
          );
          if (stopped) break;
          if (batch.rows.length === 0) {
            const reason = await pause(pingMs, gate);
            if (stopped) break;
            if (reason === "revoke") {
              write(revoked(input.actor.signer));
              break;
            }
            if (reason === "remove") {
              write(removed(input.actor.wallet));
              break;
            }
            if (reason === "ping") write(": ping\n\n");
            continue;
          }
          for (const row of batch.rows) {
            const seq = Number(row.seq);
            const envelope = typeof row.envelope === "string" ? JSON.parse(row.envelope) : row.envelope;
            write(`id: ${seq}\ndata: ${JSON.stringify(envelope)}\n\n`);
            cursor = seq;
          }
        }
      } catch (error) {
        drop();
        controller.error(error);
        return;
      }
      drop();
      if (!stopped) controller.close();
    },
    cancel() {
      stopped = true;
      gate.wake();
      drop();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
  });
}

function revoked(signer: string): string {
  return `event: revoked\ndata: ${JSON.stringify({ signer })}\n\n`;
}

function removed(wallet: string): string {
  return `event: removed\ndata: ${JSON.stringify({ wallet })}\n\n`;
}

function parse(payload: string): { g?: unknown; r?: unknown; signer?: unknown; wallet?: unknown; groupId?: unknown } | null {
  try {
    const value = JSON.parse(payload) as unknown;
    if (value === null || typeof value !== "object") return null;
    return value as { g?: unknown; r?: unknown; signer?: unknown; wallet?: unknown; groupId?: unknown };
  } catch {
    return null;
  }
}

type GateReason = "wake" | "revoke" | "remove" | "drop";

class Gate {
  private queued: Exclude<GateReason, "drop"> | null = null;
  private waiter: ((reason: GateReason) => void) | null = null;

  wait(): Promise<GateReason> {
    if (this.queued) {
      const reason = this.queued;
      this.queued = null;
      return Promise.resolve(reason);
    }
    return new Promise((resolve) => {
      this.waiter = resolve;
    });
  }

  cancelWait(): void {
    const resolve = this.waiter;
    this.waiter = null;
    resolve?.("drop");
  }

  wake(): void {
    this.push("wake");
  }

  revoke(): void {
    this.push("revoke");
  }

  remove(): void {
    this.push("remove");
  }

  private push(reason: "wake" | "revoke" | "remove"): void {
    if (this.queued !== "revoke" && this.queued !== "remove") this.queued = reason;
    const resolve = this.waiter;
    if (!resolve) return;
    this.waiter = null;
    const next = this.queued ?? reason;
    this.queued = null;
    resolve(next);
  }
}

function pause(ms: number, gate: Gate): Promise<"wake" | "revoke" | "remove" | "ping"> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (reason: "wake" | "revoke" | "remove" | "ping") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(reason);
    };
    timer = setTimeout(() => {
      gate.cancelWait();
      finish("ping");
    }, ms);
    if (typeof timer === "object" && timer !== null && "unref" in timer) timer.unref();
    void gate.wait().then((reason) => {
      if (reason === "drop") return;
      finish(reason);
    });
  });
}
