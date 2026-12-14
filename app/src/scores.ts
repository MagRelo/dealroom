import { TEXT_MAX, type LogRow } from '@/rooms';

export const WORDS_MAX = TEXT_MAX;

export type ScoreValue = -1 | 0 | 1;

export type ScoreBucket = {
  total: number;
  average: number | null;
  byValue: { '-1': number; '0': number; '1': number };
};

export type ScoresSummary = ScoreBucket & {
  byDay: Array<ScoreBucket & { day: string; targetType: string }>;
  bySigner: Array<ScoreBucket & { signer: string }>;
};

/** True for a verified action this member's agent took with the member wallet. */
export function canScoreAction(row: LogRow, agentSigner: string | null, member: string | null): boolean {
  if (!row.verified || !agentSigner || !member) return false;
  const wallet = row.envelope.wallet;
  if (!wallet || wallet.toLowerCase() !== member.toLowerCase()) return false;
  return row.envelope.signer.toLowerCase() === agentSigner.toLowerCase();
}

export function scoreForSigner(summary: ScoresSummary, signer: string): ScoreBucket | null {
  const key = signer.toLowerCase();
  return summary.bySigner.find((row) => row.signer.toLowerCase() === key) ?? null;
}

export function scoreAverageLine(bucket: ScoreBucket): string {
  return bucket.average === null ? 'average none' : `average ${bucket.average}`;
}

export function scoreCountsLine(bucket: ScoreBucket): string {
  return `total ${bucket.total} · -1 ${bucket.byValue['-1']} · 0 ${bucket.byValue['0']} · 1 ${bucket.byValue['1']}`;
}

export function scoreSummaryLine(bucket: ScoreBucket): string {
  return `${scoreAverageLine(bucket)} · total ${bucket.total}`;
}

export function actionScoreBody(input: {
  score: ScoreValue;
  signer: string;
  room: string;
  signerSeq: number;
  words: string;
}): string {
  const words = input.words.trim();
  return JSON.stringify({
    score: input.score,
    signer: input.signer,
    room: input.room,
    signerSeq: input.signerSeq,
    ...(words.length > 0 ? { words } : {}),
  });
}

export function parseScorePost(body: unknown): { ok: true; id: number } | null {
  if (typeof body !== 'object' || body === null) return null;
  if (!('ok' in body) || body.ok !== true) return null;
  if (!('id' in body) || typeof body.id !== 'number' || !Number.isInteger(body.id)) return null;
  return { ok: true, id: body.id };
}

export function parseScoresSummary(body: unknown): ScoresSummary | null {
  if (typeof body !== 'object' || body === null) return null;
  if (!('ok' in body) || body.ok !== true) return null;
  if (!('byDay' in body) || !Array.isArray(body.byDay)) return null;
  if (!('bySigner' in body) || !Array.isArray(body.bySigner)) return null;
  const totals = parseBucket(body);
  if (!totals) return null;
  const byDay: ScoresSummary['byDay'] = [];
  for (const raw of body.byDay) {
    const day = parseDay(raw);
    if (!day) return null;
    byDay.push(day);
  }
  const bySigner: ScoresSummary['bySigner'] = [];
  for (const raw of body.bySigner) {
    const signer = parseSigner(raw);
    if (!signer) return null;
    bySigner.push(signer);
  }
  return { ...totals, byDay, bySigner };
}

function parseBucket(raw: unknown): ScoreBucket | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if (!('total' in raw) || !('average' in raw) || !('byValue' in raw)) return null;
  if (typeof raw.total !== 'number' || !Number.isFinite(raw.total)) return null;
  if (raw.average !== null && (typeof raw.average !== 'number' || !Number.isFinite(raw.average))) {
    return null;
  }
  if (typeof raw.byValue !== 'object' || raw.byValue === null) return null;
  const neg = valueOf(raw.byValue, '-1');
  const zero = valueOf(raw.byValue, '0');
  const pos = valueOf(raw.byValue, '1');
  if (neg === null || zero === null || pos === null) return null;
  return { total: raw.total, average: raw.average, byValue: { '-1': neg, '0': zero, '1': pos } };
}

function parseDay(raw: unknown): (ScoreBucket & { day: string; targetType: string }) | null {
  const bucket = parseBucket(raw);
  if (!bucket || typeof raw !== 'object' || raw === null) return null;
  if (!('day' in raw) || !('targetType' in raw)) return null;
  if (typeof raw.day !== 'string' || typeof raw.targetType !== 'string') return null;
  if (raw.day.length === 0 || raw.targetType.length === 0) return null;
  return { ...bucket, day: raw.day, targetType: raw.targetType };
}

function parseSigner(raw: unknown): (ScoreBucket & { signer: string }) | null {
  const bucket = parseBucket(raw);
  if (!bucket || typeof raw !== 'object' || raw === null) return null;
  if (!('signer' in raw) || typeof raw.signer !== 'string' || raw.signer.length === 0) return null;
  return { ...bucket, signer: raw.signer };
}

function valueOf(raw: object, key: string): number | null {
  if (!(key in raw)) return null;
  const value = (raw as Record<string, unknown>)[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
