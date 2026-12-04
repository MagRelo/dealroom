/**
 * Posts new envelopes to connected agent endpoints.
 * A notification only enqueues work. The rows are read from the table.
 */
import { roomParties } from "@dealroom/protocol";
import { type SignerDirectory } from "./auth";
import { type Queryable } from "./log";
import { type Listener } from "./subscribe";

export const DELIVER_TIMEOUT_MS = 5_000;
const BATCH = 500;

export type Poster = (url: string, body: string, signal: AbortSignal) => Promise<void>;

type Target = { wallet: string; url: string; signer: string };
type Job = { groupId: string; room: string };

type Cursor = { seq: number; groupId: string; room: string };

export class Deliverer {
  private readonly cursors = new Map<string, Cursor>();
  private readonly pending = new Map<string, Job>();
  private readonly timeoutMs: number;
  private readonly clock: () => Date;
  private readonly stops: Array<() => Promise<void> | void> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stopped = false;

  constructor(
    private listener: Listener,
    private sql: Queryable,
    private signers: SignerDirectory,
    private post: Poster,
    options?: { timeoutMs?: number; now?: () => Date },
  ) {
    this.timeoutMs = options?.timeoutMs ?? DELIVER_TIMEOUT_MS;
    this.clock = options?.now ?? (() => new Date());
  }

  async start(): Promise<void> {
    const stop = await this.listener.listen("dr", (payload) => {
      const note = parse(payload);
      const seq = Number(note?.s);
      if (typeof note?.g !== "string" || typeof note?.r !== "string" || !Number.isInteger(seq) || seq < 1) return;
      this.enqueue(note.g, note.r, seq);
    });
    if (typeof stop === "function") this.stops.push(stop);
    this.listener.onReconnect?.(() => this.catchUp());
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending.clear();
    const stops = this.stops.splice(0);
    for (const stop of stops) await stop();
  }

  private enqueue(groupId: string, room: string, seq: number): void {
    const key = roomKey(groupId, room);
    if (!this.cursors.has(key)) this.cursors.set(key, { seq: seq - 1, groupId, room });
    this.pending.set(key, { groupId, room });
    this.schedule();
  }

  private catchUp(): void {
    for (const cursor of this.cursors.values()) {
      this.pending.set(roomKey(cursor.groupId, cursor.room), { groupId: cursor.groupId, room: cursor.room });
    }
    if (this.pending.size > 0) this.schedule();
  }

  private schedule(): void {
    if (this.stopped || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.drain();
    }, 0);
  }

  private async drain(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      while (this.pending.size > 0) {
        const jobs = [...this.pending.entries()];
        this.pending.clear();
        for (let index = 0; index < jobs.length; index += 1) {
          const job = jobs[index]?.[1];
          if (!job) continue;
          try {
            await this.deliverRoom(job.groupId, job.room);
          } catch (error) {
            for (const [key, waiting] of jobs.slice(index)) this.pending.set(key, waiting);
            throw error;
          }
        }
      }
    } catch {
      // A failed pass keeps the unfinished rooms. The next notification runs them.
    } finally {
      this.running = false;
      if (!this.stopped && this.pending.size > 0) this.schedule();
    }
  }

  private async deliverRoom(groupId: string, room: string): Promise<void> {
    const key = roomKey(groupId, room);
    const after = this.cursors.get(key)?.seq ?? 0;
    const result = await this.sql.query<{ seq: number | string; hash: string; envelope: unknown }>(
      `select seq, encode(hash, 'hex') as hash, envelope
       from dr_messages
       where group_id = $1 and room = $2 and seq > $3
       order by seq asc
       limit $4`,
      [groupId, room, after, BATCH],
    );
    if (result.rows.length === 0) return;
    const targets = await this.targets(groupId, room);
    for (const row of result.rows) {
      const seq = Number(row.seq);
      const envelope = typeof row.envelope === "string" ? JSON.parse(row.envelope) : row.envelope;
      const body = JSON.stringify({
        event: "envelope",
        groupId,
        room,
        seq,
        hash: `0x${row.hash}`,
        envelope,
        deliveredAt: this.clock().toISOString(),
      });
      for (const target of targets) await this.tryPost(target, body);
      this.cursors.set(key, { seq, groupId, room });
    }
    if (result.rows.length === BATCH) this.enqueue(groupId, room, Number(result.rows[result.rows.length - 1]!.seq) + 1);
  }

  private async targets(groupId: string, room: string): Promise<Target[]> {
    const parties = roomParties(room);
    if (parties === null) return [];
    const result = await this.sql.query<{ wallet: string; endpoint_url: string; agent_public_key: string }>(
      `select e.wallet, e.endpoint_url, e.agent_public_key
       from dr_endpoints e
       join dr_members m on m.wallet = e.wallet and m.group_id = $1
       where e.endpoint_url is not null
       order by e.wallet`,
      [groupId],
    );
    return result.rows
      .filter((row) => parties === "main" || parties.includes(row.wallet))
      .map((row) => ({ wallet: row.wallet, url: row.endpoint_url, signer: row.agent_public_key }));
  }

  private async tryPost(target: Target, body: string): Promise<void> {
    const listed = await this.signers.walletForSigner(target.signer);
    if (!listed || listed.wallet.toLowerCase() !== target.wallet) return;
    try {
      await this.post(target.url, body, AbortSignal.timeout(this.timeoutMs));
    } catch {
      // A failed or timed-out delivery is dropped. The agent catches up by reading.
    }
  }
}

function roomKey(groupId: string, room: string): string {
  return `${groupId}/${room}`;
}

function parse(payload: string): { g?: unknown; r?: unknown; s?: unknown; signer?: unknown } | null {
  try {
    const value = JSON.parse(payload) as unknown;
    if (value === null || typeof value !== "object") return null;
    return value as { g?: unknown; r?: unknown; s?: unknown; signer?: unknown };
  } catch {
    return null;
  }
}
