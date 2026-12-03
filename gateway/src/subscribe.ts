/**
 * Live room stream. A notification only wakes a subscriber; the rows are
 * read from the table. Revoke arrives as a dr_revoke payload, not a direct call.
 */
import { type Actor, type SignerDirectory } from "./auth";
import { type Queryable } from "./log";

const BATCH = 500;
export const PING_MS = 25_000;

export type Listener = {
  listen(channel: string, onPayload: (payload: string) => void): Promise<unknown>;
};

type Sub = {
  groupId: string;
  room: string;
  signer: string;
  wake: () => void;
  revoke: () => void;
};

export class NotifyHub {
  private subs: Sub[] = [];

  constructor(private listener: Listener) {}

  async start(): Promise<void> {
    await this.listener.listen("dr", (payload) => {
      const note = parse(payload);
      const groupId = note?.g;
      const room = note?.r;
      if (typeof groupId !== "string" || typeof room !== "string") return;
      for (const sub of this.subs) {
        if (sub.groupId === groupId && sub.room === room) sub.wake();
      }
    });
    await this.listener.listen("dr_revoke", (payload) => {
      const signer = parse(payload)?.signer;
      if (typeof signer !== "string") return;
      for (const sub of this.subs) {
        if (sub.signer === signer) sub.revoke();
      }
    });
  }

  subscribe(input: { groupId: string; room: string; signer: string; wake: () => void; revoke: () => void }): () => void {
    const sub: Sub = { ...input };
    this.subs.push(sub);
    return () => {
      this.subs = this.subs.filter((item) => item !== sub);
    };
  }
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
    wake: () => gate.wake(),
    revoke: () => gate.revoke(),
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
          if (input.actor.kind === "agent") {
            const listed = await input.signers.walletForSigner(input.actor.signer);
            if (!listed) {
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

function parse(payload: string): { g?: unknown; r?: unknown; signer?: unknown } | null {
  try {
    const value = JSON.parse(payload) as unknown;
    if (value === null || typeof value !== "object") return null;
    return value as { g?: unknown; r?: unknown; signer?: unknown };
  } catch {
    return null;
  }
}

class Gate {
  private queued: "wake" | "revoke" | null = null;
  private waiter: ((reason: "wake" | "revoke" | "drop") => void) | null = null;

  wait(): Promise<"wake" | "revoke" | "drop"> {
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

  private push(reason: "wake" | "revoke"): void {
    if (this.queued !== "revoke") this.queued = reason;
    const resolve = this.waiter;
    if (!resolve) return;
    this.waiter = null;
    const next = this.queued ?? reason;
    this.queued = null;
    resolve(next);
  }
}

function pause(ms: number, gate: Gate): Promise<"wake" | "revoke" | "ping"> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (reason: "wake" | "revoke" | "ping") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(reason);
    };
    timer = setTimeout(() => {
      gate.cancelWait();
      finish("ping");
    }, ms);
    void gate.wait().then((reason) => {
      if (reason === "drop") return;
      finish(reason);
    });
  });
}
