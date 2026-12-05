/**
 * Supervision scores. One tap is one row. Aggregates carry no words.
 */
import { type Actor } from "../auth";
import { type Queryable, type Sql } from "../log";

type Database = Sql & Queryable;

export type RouteResult = { status: number; body: unknown };

// Feedback words are short by nature; the message text cap is 2000.
const WORDS_MAX = 2000;

export async function recordScore(
  sql: Database,
  actor: Actor,
  body: string,
  gatewaySigner?: string,
): Promise<RouteResult> {
  if (actor.kind !== "owner") {
    return { status: 403, body: { error: { code: "forbidden", message: "owner session required" } } };
  }
  let value: unknown;
  try {
    value = JSON.parse(body) as unknown;
  } catch {
    return { status: 400, body: { error: { code: "invalid_query", message: "body must be json" } } };
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { status: 400, body: { error: { code: "invalid_query", message: "body must be an object" } } };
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
    return { status: 400, body: { error: { code: "invalid_query", message: "score must be -1, 0, or 1" } } };
  }
  if (record.words !== undefined && record.words !== null && typeof record.words !== "string") {
    return { status: 400, body: { error: { code: "invalid_query", message: "words must be a string" } } };
  }
  if (typeof record.words === "string" && record.words.length > WORDS_MAX) {
    return { status: 400, body: { error: { code: "invalid_query", message: `words must be at most ${WORDS_MAX} characters` } } };
  }
  if (record.summaryId !== undefined && record.summaryId !== null && typeof record.summaryId !== "string") {
    return { status: 400, body: { error: { code: "invalid_query", message: "summaryId must be a string" } } };
  }
  if (typeof record.summaryId === "string" && (record.summaryId.length === 0 || record.summaryId.length > 200)) {
    return { status: 400, body: { error: { code: "invalid_query", message: "summaryId must be a non-empty string of at most 200 characters" } } };
  }
  const cited = [record.signer, record.room, record.signerSeq].filter((item) => item !== undefined && item !== null);
  if (cited.length !== 0 && cited.length !== 3) {
    return { status: 400, body: { error: { code: "invalid_query", message: "score citation must include signer, room, and signerSeq" } } };
  }
  let signer: string | null = null;
  let room: string | null = null;
  let signerSeq: number | null = null;
  if (cited.length === 3) {
    if (typeof record.signer !== "string" || record.signer.length === 0) {
      return { status: 400, body: { error: { code: "invalid_query", message: "signer must be a string" } } };
    }
    if (typeof record.room !== "string" || record.room.length === 0) {
      return { status: 400, body: { error: { code: "invalid_query", message: "room must be a string" } } };
    }
    if (typeof record.signerSeq !== "number" || !Number.isInteger(record.signerSeq) || record.signerSeq < 1) {
      return { status: 400, body: { error: { code: "invalid_query", message: "signerSeq must be an integer >= 1" } } };
    }
    signer = record.signer;
    room = record.room;
    signerSeq = record.signerSeq;
    if (gatewaySigner !== undefined && signer.toLowerCase() === gatewaySigner.toLowerCase()) {
      return { status: 400, body: { error: { code: "invalid_query", message: "gateway receipts are not scored" } } };
    }
  }
  const summaryId = typeof record.summaryId === "string" ? record.summaryId : null;
  if (cited.length === 3 && summaryId !== null) {
    return { status: 400, body: { error: { code: "invalid_query", message: "a score cites a summary or one action, not both" } } };
  }
  // One tap is one row, as before: a second score for the same target is a
  // second row, not an update. The target is what the aggregates group by.
  const targetType = cited.length === 3 ? "action" : "summary";
  const targetId = cited.length === 3 ? `${signer}:${room}:${signerSeq}` : summaryId;
  const words = typeof record.words === "string" ? record.words : null;
  const inserted = await sql.query<{ id: number | string }>(
    `insert into dr_scores (reviewer_id, score, signer, room, signer_seq, target_type, target_id, words) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [actor.wallet, record.score, signer, room, signerSeq, targetType, targetId, words],
  );
  const id = inserted.rows[0]?.id;
  if (id === undefined) throw new Error("insert did not return id");
  return { status: 200, body: { ok: true, id: Number(id) } };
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
export async function scoresSummary(sql: Database): Promise<RouteResult> {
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
  return {
    status: 200,
    body: {
      ok: true,
      ...bucket(total),
      byDay: days.rows.map((row) => ({ day: row.day, targetType: row.target_type, ...bucket(row) })),
      bySigner: signers.rows.map((row) => ({ signer: row.signer, ...bucket(row) })),
    },
  };
}
