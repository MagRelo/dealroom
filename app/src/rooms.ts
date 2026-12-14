import {
  checkEnvelopeShape,
  envelopeHash,
  envelopeSigValid,
  isPollRoom,
  type ChainHead,
  type Envelope,
} from '@dealroom/protocol/envelope';

import { fingerprint, stringField } from '@/display';

export const TEXT_MAX = 2000;

export type RoomKind = 'group' | 'direct' | 'poll';

export type RoomListItem = {
  groupId: string;
  room: string;
  kind: RoomKind;
  members: string[];
  adminWallet: string;
  name: string | null;
  head: { seq: number; hash: string } | null;
};

export type PollListItem = {
  pollId: string;
  question: string;
  status: 'open' | 'closed';
};

const MEMBER_WALLET = /^0x[0-9a-fA-F]{40}$/;

export type LogRow = {
  seq: number;
  hash: string;
  envelope: Envelope;
  verified: boolean;
};

export function roomApiPath(
  groupId: string,
  room: string,
  suffix: 'messages' | 'subscribe',
): string {
  return `/groups/${groupId}/rooms/${encodeURIComponent(room)}/${suffix}`;
}

export function parsePollList(body: unknown): PollListItem[] | null {
  if (typeof body !== 'object' || body === null || !('polls' in body) || !Array.isArray(body.polls)) {
    return null;
  }
  const polls: PollListItem[] = [];
  for (const raw of body.polls) {
    if (typeof raw !== 'object' || raw === null) return null;
    if (!('pollId' in raw) || !('question' in raw) || !('status' in raw)) return null;
    if (typeof raw.pollId !== 'string' || typeof raw.question !== 'string') return null;
    if (raw.status !== 'open' && raw.status !== 'closed') return null;
    const question = raw.question.length > 0 ? raw.question : raw.pollId;
    polls.push({ pollId: raw.pollId, question, status: raw.status });
  }
  return polls;
}

/** Home list: groups, and a direct room only after it has a message. Polls stay inside the group. */
export function roomsForHome(rooms: readonly RoomListItem[]): RoomListItem[] {
  return rooms.filter((item) => {
    if (item.kind === 'poll') return false;
    if (item.kind === 'direct') return item.head !== null;
    return true;
  });
}

export function parseRooms(body: unknown): RoomListItem[] | null {
  if (typeof body !== 'object' || body === null || !('rooms' in body) || !Array.isArray(body.rooms)) {
    return null;
  }
  const rooms: RoomListItem[] = [];
  for (const raw of body.rooms) {
    const item = parseRoom(raw);
    if (item) rooms.push(item);
  }
  if (body.rooms.length > 0 && rooms.length === 0) return null;
  return rooms;
}

export function parseCreatedGroup(body: unknown): { groupId: string; adminWallet: string } | null {
  if (typeof body !== 'object' || body === null) return null;
  if (!('groupId' in body) || !('adminWallet' in body)) return null;
  if (typeof body.groupId !== 'string' || typeof body.adminWallet !== 'string') return null;
  if (body.groupId.length === 0 || body.adminWallet.length === 0) return null;
  return { groupId: body.groupId, adminWallet: body.adminWallet };
}

export function parseMessagePage(body: unknown): { messages: LogRow[]; nextAfter: number } | null {
  if (typeof body !== 'object' || body === null) return null;
  if (!('messages' in body) || !Array.isArray(body.messages) || !('nextAfter' in body)) return null;
  if (typeof body.nextAfter !== 'number' || !Number.isInteger(body.nextAfter)) return null;
  const messages: LogRow[] = [];
  for (const raw of body.messages) {
    const row = parseWrappedMessage(raw);
    if (row) messages.push(row);
  }
  return { messages, nextAfter: body.nextAfter };
}

export function logRowFromEnvelope(seq: number, raw: unknown, hash?: string): LogRow | null {
  const shape = checkEnvelopeShape(raw);
  if (!shape.ok) return null;
  const computed = envelopeHash(shape.envelope);
  const sig = shape.envelope.sig;
  const verified =
    typeof sig === 'string' && envelopeSigValid(computed, sig, shape.envelope.signer);
  return { seq, hash: hash ?? computed, envelope: shape.envelope, verified };
}

export function mergeRows(existing: LogRow[], incoming: readonly LogRow[]): LogRow[] {
  const map = new Map(existing.map((row) => [row.seq, row]));
  for (const row of incoming) map.set(row.seq, row);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

export function speakerHead(rows: readonly LogRow[], signer: string): ChainHead {
  let head: ChainHead = null;
  for (const row of rows) {
    if (row.envelope.signer !== signer || !row.verified) continue;
    if (!head || row.envelope.signerSeq > head.signerSeq) {
      head = { signerSeq: row.envelope.signerSeq, hash: row.hash };
    }
  }
  return head;
}

export function describeRow(
  row: LogRow,
  gatewaySigner: string | null,
): { heading: string; body: string } {
  if (!row.verified) return { heading: 'Unverified', body: '' };
  const signer = row.envelope.signer;
  const body = row.envelope.body;
  if (gatewaySigner && signer.toLowerCase() === gatewaySigner.toLowerCase()) {
    return { heading: gatewayHeading(body), body: gatewayBody(body) };
  }
  return { heading: fingerprint(signer), body: memberBody(body) };
}

function memberBody(body: Record<string, unknown>): string {
  if (stringField(body, 'kind') === 'spitshake') {
    const action = stringField(body, 'action') ?? 'spitshake';
    const fields = body.fields;
    const proposition =
      fields !== null &&
      typeof fields === 'object' &&
      'proposition' in fields &&
      typeof fields.proposition === 'string'
        ? fields.proposition
        : '';
    return proposition.length > 0 ? `${action}: ${proposition}` : action;
  }
  return stringField(body, 'text') ?? '';
}

export function isPollKind(room: string, kind?: RoomKind): boolean {
  return kind === 'poll' || isPollRoom(room) !== null;
}

export function isGroupAdmin(adminWallet: string, member: string | null): boolean {
  return member !== null && adminWallet.toLowerCase() === member.toLowerCase();
}

export function parseMemberWallet(raw: string): string | null {
  const trimmed = raw.trim();
  if (!MEMBER_WALLET.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function parseRoom(raw: unknown): RoomListItem | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if (
    !('groupId' in raw) ||
    !('room' in raw) ||
    !('kind' in raw) ||
    !('members' in raw) ||
    !('head' in raw)
  ) {
    return null;
  }
  if (typeof raw.groupId !== 'string' || typeof raw.room !== 'string') return null;
  const adminWallet =
    'adminWallet' in raw && typeof raw.adminWallet === 'string' ? raw.adminWallet : '';
  const name = 'name' in raw && typeof raw.name === 'string' && raw.name.length > 0 ? raw.name : null;
  if (raw.kind !== 'group' && raw.kind !== 'direct' && raw.kind !== 'poll') return null;
  if (!Array.isArray(raw.members) || raw.members.some((member) => typeof member !== 'string')) return null;
  const head = parseHead(raw.head);
  if (head === undefined) return null;
  return {
    groupId: raw.groupId,
    room: raw.room,
    kind: raw.kind,
    members: raw.members,
    adminWallet,
    name,
    head,
  };
}

function parseHead(raw: unknown): { seq: number; hash: string } | null | undefined {
  if (raw === null) return null;
  if (typeof raw !== 'object' || !('seq' in raw) || !('hash' in raw)) return undefined;
  if (typeof raw.seq !== 'number' || !Number.isInteger(raw.seq) || typeof raw.hash !== 'string') {
    return undefined;
  }
  return { seq: raw.seq, hash: raw.hash };
}

function parseWrappedMessage(raw: unknown): LogRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if (!('seq' in raw) || !('hash' in raw) || !('envelope' in raw)) return null;
  if (typeof raw.seq !== 'number' || !Number.isInteger(raw.seq) || typeof raw.hash !== 'string') return null;
  return logRowFromEnvelope(raw.seq, raw.envelope, raw.hash);
}

function gatewayHeading(body: Record<string, unknown>): string {
  const kind = stringField(body, 'kind');
  if (kind === 'poll-open') return 'Poll opened';
  if (kind === 'poll-closed') return 'Poll closed';
  if (kind === 'tree-change') return 'Voting tree';
  if (kind === 'send-receipt') return 'Send receipt';
  if (kind === 'ballot') return 'Ballot';
  return 'Gateway';
}

function gatewayBody(body: Record<string, unknown>): string {
  const kind = stringField(body, 'kind');
  if (kind === 'ballot') return stringField(body, 'text') ?? 'Ballot cast';
  if (kind === 'send-receipt') {
    const amount = stringField(body, 'amount') ?? '';
    const counterparty = stringField(body, 'counterparty') ?? '';
    const ticket = stringField(body, 'ticketHash') ?? '';
    return [amount && `stake ${amount}`, counterparty && `to ${counterparty}`, ticket && fingerprint(ticket)]
      .filter((part): part is string => typeof part === 'string' && part.length > 0)
      .join('\n');
  }
  return stringField(body, 'text') ?? '';
}
