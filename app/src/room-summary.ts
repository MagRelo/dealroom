import { isPollRoom } from '@dealroom/protocol/envelope';

import type { LogRow } from '@/rooms';

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NONCE = /^[0-9a-fA-F]{32}$/;
const TICKET = /^(?:0x)?([0-9a-fA-F]{64})$/;

export type AgreementStatus = 'Open' | 'Accepted' | 'Disputed' | 'Settled' | 'Expired' | 'Paid';

export type AgreementFields = {
  nonce: string;
  partyA: string;
  partyAAmount: string;
  partyASide: string;
  partyB: string;
  partyBAmount: string;
  partyBSide: string;
  proposition: string;
  quote: string;
  terms: string;
  total: string;
};

export type AgreementView = {
  hash: string;
  status: AgreementStatus;
  proposition: string;
  partyA: string;
  partyB: string | null;
  partyASide: string;
  partyBSide: string;
  partyAAmount: string;
  partyBAmount: string;
  terms: string;
  quote: string;
  expiresAt: string;
  seq: number;
  fields: AgreementFields;
  partyASignature: string;
};

/** Present for the display fold. Not a Kernel ticket signature. */
export const DISPLAY_TICKET_SIGNATURE = '0xdisplay';

export type AgreementAction = 'accept' | 'dispute' | 'settle';

export function waitingOnYou(item: AgreementView, member: string | null): boolean {
  if (item.status !== 'Accepted' || member === null || !ADDRESS.test(member)) return false;
  const self = member.toLowerCase();
  return item.partyA.toLowerCase() === self || item.partyB?.toLowerCase() === self;
}

export function nextActions(item: AgreementView, member: string | null): AgreementAction[] {
  if (!member || !ADDRESS.test(member)) return [];
  const self = member.toLowerCase();
  if (item.status === 'Open' && (item.partyB === null || item.partyB.toLowerCase() === self)) {
    return ['accept'];
  }
  if (item.status === 'Accepted' && (item.partyA.toLowerCase() === self || item.partyB?.toLowerCase() === self)) {
    return ['dispute', 'settle'];
  }
  return [];
}

export function agreementEnvelopeBody(
  item: AgreementView,
  action: AgreementAction,
  member: string,
  question?: string,
): Record<string, unknown> | null {
  if (!nextActions(item, member).includes(action)) return null;
  const wallet = member.toLowerCase();
  const shared = {
    kind: 'spitshake',
    ticketHash: item.hash,
    fields: item.fields,
    expiresAt: item.expiresAt,
  };
  if (action === 'accept') {
    return {
      ...shared,
      action: 'accept',
      signatures: [
        { party: 'A', address: item.fields.partyA, signature: item.partyASignature },
        { party: 'B', address: wallet, signature: DISPLAY_TICKET_SIGNATURE },
      ],
    };
  }
  if (action === 'dispute') {
    const asked = question?.trim() ?? '';
    if (asked.length === 0) return null;
    return { ...shared, action: 'dispute', question: asked };
  }
  return {
    ...shared,
    action: 'settle',
    signatures: [{ party: 'owed', address: wallet, signature: DISPLAY_TICKET_SIGNATURE }],
  };
}

export type OpenPollView = {
  pollId: string;
  question: string;
  seq: number;
};

export type RoomSummary = {
  waitingTickets: AgreementView[];
  waitingPolls: OpenPollView[];
  agreements: AgreementView[];
};

type FoldStatus = Exclude<AgreementStatus, 'Paid'>;

type Book = {
  status: FoldStatus;
  hash: string;
  fields: AgreementFields;
  expiresAt: number;
  expiresAtText: string;
  partyA: string;
  partyB: string | null;
  partyASignature: string;
  seq: number;
};

type Signature = { party: string; address: string; signature: string };

type FoldMessage = {
  seq: number;
  sender: string;
  action: string;
  fields: unknown;
  signatures: unknown;
  expiresAt: unknown;
  question: unknown;
  ticket: string;
};

/**
 * Display fold of one room. Signature bytes are treated as present, not checked.
 * The gateway re-checks them when a ticket is settled.
 */
export function summarizeRoom(
  rows: readonly LogRow[],
  input: { member: string | null; gatewaySigner: string | null; now: Date },
): RoomSummary {
  const now = input.now.getTime();
  const ordered = [...rows].sort((left, right) => left.seq - right.seq);
  const books = new Map<string, Book>();
  const paid = new Set<string>();
  const polls = new Map<string, OpenPollView & { closed: boolean }>();

  for (const row of ordered) {
    if (!row.verified) continue;
    const body = row.envelope.body;
    const kind = text(body, 'kind');
    const gateway = isGateway(row.envelope.signer, input.gatewaySigner);
    if (kind === 'spitshake') {
      const ticket = ticketKey(body.ticketHash);
      const sender = row.envelope.wallet ?? '';
      const action = text(body, 'action') ?? '';
      if (!ticket) continue;
      const next = apply(books.get(ticket) ?? null, {
        seq: row.seq,
        sender,
        action,
        fields: body.fields,
        signatures: body.signatures,
        expiresAt: body.expiresAt,
        question: body.question,
        ticket,
      }, now);
      if (next) books.set(ticket, next);
      continue;
    }
    if (kind === 'send-receipt' && gateway) {
      const ticket = ticketKey(body.ticketHash);
      if (ticket) paid.add(ticket);
      continue;
    }
    if (gateway && (kind === 'poll-open' || kind === 'poll-closed')) {
      const pollId = text(body, 'pollId');
      if (!pollId || isPollRoom(`poll:${pollId}`) === null) continue;
      const current = polls.get(pollId);
      if (kind === 'poll-open') {
        const question = text(body, 'question');
        polls.set(pollId, {
          pollId,
          question: question && question.length > 0 ? question : pollId,
          seq: row.seq,
          closed: false,
        });
      } else if (current && row.seq >= current.seq) {
        polls.set(pollId, { ...current, closed: true });
      }
      continue;
    }
  }

  const agreements = [...books.values()]
    .map((book) => {
      const current = book.status === 'Open' && now >= book.expiresAt ? { ...book, status: 'Expired' as const } : book;
      return toView(current, paid.has(book.hash));
    })
    .sort((left, right) => statusOrder(left.status) - statusOrder(right.status) || left.seq - right.seq);
  const waitingTickets = agreements.filter((item) => waitingOnYou(item, input.member));
  const waitingPolls = [...polls.values()]
    .filter((item) => !item.closed)
    .map(({ pollId, question, seq }) => ({ pollId, question, seq }))
    .sort((left, right) => left.seq - right.seq);

  return { waitingTickets, waitingPolls, agreements };
}

const STATUS_ORDER: Record<AgreementStatus, number> = {
  Open: 0,
  Accepted: 1,
  Paid: 2,
  Disputed: 3,
  Settled: 4,
  Expired: 5,
};

function statusOrder(status: AgreementStatus): number {
  return STATUS_ORDER[status];
}

function apply(book: Book | null, message: FoldMessage, now: number): Book | null {
  if (message.action === 'offer') return offer(book, message);
  if (!book) return null;
  if (book.status === 'Open' && now >= book.expiresAt) return { ...book, status: 'Expired' };
  if (book.status === 'Expired') return book;
  if (message.action === 'accept') return accept(book, message);
  if (message.action === 'dispute') return dispute(book, message);
  if (message.action === 'settle') return settle(book, message);
  return book;
}

function offer(book: Book | null, message: FoldMessage): Book | null {
  if (book) return book;
  const fields = readTicketFields(message.fields);
  const expiresAt = typeof message.expiresAt === 'string' ? Date.parse(message.expiresAt) : Number.NaN;
  if (!fields || !Number.isFinite(expiresAt)) return null;
  if (!sameAddress(message.sender, fields.partyA)) return null;
  const partyASignature = signatures(message.signatures).find(
    (item) => item.party === 'A' && sameAddress(item.address, fields.partyA),
  );
  if (!partyASignature) return null;
  return {
    status: 'Open',
    hash: message.ticket,
    fields,
    expiresAt,
    expiresAtText: message.expiresAt as string,
    partyA: fields.partyA.toLowerCase(),
    partyB: fields.partyB === '' ? null : fields.partyB.toLowerCase(),
    partyASignature: partyASignature.signature,
    seq: message.seq,
  };
}

function accept(book: Book, message: FoldMessage): Book {
  if (book.status !== 'Open') return book;
  const fields = readTicketFields(message.fields);
  if (!fields || !sameFields(fields, book.fields)) return book;
  const signers = signatures(message.signatures);
  const partyB = signers.find((item) => item.party === 'B');
  if (!partyB || !ADDRESS.test(partyB.address)) return book;
  if (fields.partyB !== '' && !sameAddress(fields.partyB, partyB.address)) return book;
  if (!sameAddress(message.sender, partyB.address)) return book;
  if (!signed(signers, 'A', fields.partyA) || !signed(signers, 'B', partyB.address)) return book;
  return {
    ...book,
    status: 'Accepted',
    partyB: partyB.address.toLowerCase(),
  };
}

function dispute(book: Book, message: FoldMessage): Book {
  if (book.status !== 'Accepted') return book;
  if (!isParty(book, message.sender)) return book;
  if (typeof message.question !== 'string' || message.question.length === 0) return book;
  return { ...book, status: 'Disputed' };
}

function settle(book: Book, message: FoldMessage): Book {
  if (book.status !== 'Accepted') return book;
  const owed = signatures(message.signatures).find(
    (item) => item.party === 'owed' && isParty(book, item.address),
  );
  if (!owed) return book;
  return { ...book, status: 'Settled' };
}

function toView(book: Book, paid: boolean): AgreementView {
  return {
    hash: book.hash,
    status: paid ? 'Paid' : book.status,
    proposition: book.fields.proposition,
    partyA: book.partyA,
    partyB: book.partyB,
    partyASide: book.fields.partyASide,
    partyBSide: book.fields.partyBSide,
    partyAAmount: book.fields.partyAAmount,
    partyBAmount: book.fields.partyBAmount,
    terms: book.fields.terms,
    quote: book.fields.quote,
    expiresAt: book.expiresAtText,
    seq: book.seq,
    fields: book.fields,
    partyASignature: book.partyASignature,
  };
}

function readTicketFields(value: unknown): AgreementFields | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const nonce = text(raw, 'nonce');
  const partyA = text(raw, 'partyA');
  const partyB = text(raw, 'partyB');
  const partyASide = text(raw, 'partyASide');
  const partyBSide = text(raw, 'partyBSide');
  const proposition = text(raw, 'proposition');
  const quote = text(raw, 'quote');
  const terms = text(raw, 'terms');
  const partyAAmount = amount(raw.partyAAmount);
  const partyBAmount = amount(raw.partyBAmount);
  const total = amount(raw.total);
  if (
    nonce === null ||
    !NONCE.test(nonce) ||
    partyA === null ||
    !ADDRESS.test(partyA) ||
    partyB === null ||
    (partyB !== '' && !ADDRESS.test(partyB)) ||
    partyASide === null ||
    partyBSide === null ||
    proposition === null ||
    quote === null ||
    terms === null ||
    partyAAmount === null ||
    partyBAmount === null ||
    total === null ||
    BigInt(total) !== BigInt(partyAAmount) + BigInt(partyBAmount)
  ) {
    return null;
  }
  return {
    nonce,
    partyA,
    partyAAmount,
    partyASide,
    partyB,
    partyBAmount,
    partyBSide,
    proposition,
    quote,
    terms,
    total,
  };
}

function sameFields(left: AgreementFields, right: AgreementFields): boolean {
  return (
    left.nonce === right.nonce &&
    left.partyA === right.partyA &&
    left.partyAAmount === right.partyAAmount &&
    left.partyASide === right.partyASide &&
    left.partyB === right.partyB &&
    left.partyBAmount === right.partyBAmount &&
    left.partyBSide === right.partyBSide &&
    left.proposition === right.proposition &&
    left.quote === right.quote &&
    left.terms === right.terms &&
    left.total === right.total
  );
}

function signatures(value: unknown): Signature[] {
  if (!Array.isArray(value)) return [];
  const parsed: Signature[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.party !== 'string' || typeof raw.address !== 'string' || typeof raw.signature !== 'string') {
      continue;
    }
    if (raw.signature.length === 0) continue;
    parsed.push({ party: raw.party, address: raw.address, signature: raw.signature });
  }
  return parsed;
}

function signed(list: Signature[], party: string, wallet: string): boolean {
  return list.some((item) => item.party === party && sameAddress(item.address, wallet));
}

function isParty(book: Book, wallet: string): boolean {
  return sameAddress(wallet, book.partyA) || (book.partyB !== null && sameAddress(wallet, book.partyB));
}

function sameAddress(left: string, right: string): boolean {
  if (!ADDRESS.test(left) || !ADDRESS.test(right)) return false;
  return left.toLowerCase() === right.toLowerCase();
}

function ticketKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = TICKET.exec(value.trim());
  const hex = match?.[1];
  return hex ? `0x${hex.toLowerCase()}` : null;
}

function text(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  return typeof value === 'string' ? value : null;
}

function amount(value: unknown): string | null {
  if (typeof value === 'bigint' && value >= 0n) return value.toString();
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return String(value);
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value).toString();
  return null;
}

function isGateway(signer: string, gatewaySigner: string | null): boolean {
  return gatewaySigner !== null && signer.toLowerCase() === gatewaySigner.toLowerCase();
}
