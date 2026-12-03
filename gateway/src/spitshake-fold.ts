/**
 * The part of Spitshake 0.12 the strict-send check needs.
 * The ticket hash is SHA-256 of the eleven fields. A signature is the Kernel
 * wrap of the Spitshake EIP-712 digest. No network and no Privy.
 */
import { BASE_CHAIN_ID, kernelEnvelopeSignatureValid } from "@dealroom/protocol";
import { getAddress, hashTypedData, sha256, toBytes, type Hex } from "viem";

const KEYS = [
  "nonce",
  "partyA",
  "partyAAmount",
  "partyASide",
  "partyB",
  "partyBAmount",
  "partyBSide",
  "proposition",
  "quote",
  "terms",
  "total",
] as const;

const AMOUNTS = new Set<string>(["partyAAmount", "partyBAmount", "total"]);
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NONCE = /^[0-9a-fA-F]{32}$/;

export type TicketFields = {
  nonce: string;
  partyA: string;
  partyAAmount: bigint;
  partyASide: string;
  partyB: string;
  partyBAmount: bigint;
  partyBSide: string;
  proposition: string;
  quote: string;
  terms: string;
  total: bigint;
};

export type FoldStatus = "Open" | "Accepted" | "Paid" | "Settled" | "Expired" | "Disputed";

export type Folded = {
  status: FoldStatus;
  hash: string;
  partyA: string;
  partyB: string | null;
  partyAAmount: string;
  partyBAmount: string;
  signedA: boolean;
  signedB: boolean;
};

export type FoldMessage = {
  seq: number;
  sender: string;
  action: string;
  fields?: unknown;
  signatures?: unknown;
  expiresAt?: unknown;
  txHash?: unknown;
  amount?: unknown;
  to?: unknown;
  question?: unknown;
};

type Signature = { party: string; address: string; signature: string };

type OpenBook = {
  status: FoldStatus;
  fields: TicketFields;
  hash: string;
  expiresAt: number;
  partyA: string;
  partyB: string | null;
  signedA: boolean;
  signedB: boolean;
};

const TICKET_TYPES = {
  Ticket: [
    { name: "partyA", type: "string" },
    { name: "partyB", type: "string" },
    { name: "proposition", type: "string" },
    { name: "partyASide", type: "string" },
    { name: "partyBSide", type: "string" },
    { name: "partyAAmount", type: "uint256" },
    { name: "partyBAmount", type: "uint256" },
    { name: "total", type: "uint256" },
    { name: "quote", type: "string" },
    { name: "terms", type: "string" },
    { name: "nonce", type: "string" },
  ],
} as const;

const SETTLEMENT_TYPES = {
  Settlement: [{ name: "hash", type: "string" }],
} as const;

export function canonicalTicket(fields: TicketFields): string {
  const parts = KEYS.map((key) => {
    const value = fields[key];
    const encoded = AMOUNTS.has(key) ? String(value) : JSON.stringify(value);
    return `${JSON.stringify(key)}:${encoded}`;
  });
  return `{${parts.join(",")}}`;
}

/** 64 lowercase hex characters, no 0x. */
export function ticketHash(fields: TicketFields): string {
  return sha256(toBytes(canonicalTicket(fields))).slice(2);
}

export function ticketDigest(fields: TicketFields): Hex {
  return hashTypedData({
    domain: { name: "Spitshake", version: "0.12", chainId: BASE_CHAIN_ID },
    types: TICKET_TYPES,
    primaryType: "Ticket",
    message: fields,
  });
}

export async function ticketSignatureValid(fields: TicketFields, wallet: string, signature: string): Promise<boolean> {
  if (!ADDRESS.test(wallet)) return false;
  return kernelEnvelopeSignatureValid({
    digest: ticketDigest(fields),
    chainId: BASE_CHAIN_ID,
    wallet: getAddress(wallet),
    signature: signature as Hex,
  });
}

export function readTicketFields(value: unknown): TicketFields | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const text = (key: string): string | null => (typeof raw[key] === "string" ? raw[key] : null);
  const amount = (key: string): bigint | null => {
    const item = raw[key];
    if (typeof item === "bigint" && item >= 0n) return item;
    if (typeof item === "number" && Number.isInteger(item) && item >= 0) return BigInt(item);
    if (typeof item === "string" && /^\d+$/.test(item)) return BigInt(item);
    return null;
  };
  const nonce = text("nonce");
  const partyA = text("partyA");
  const partyB = text("partyB");
  const partyASide = text("partyASide");
  const partyBSide = text("partyBSide");
  const proposition = text("proposition");
  const quote = text("quote");
  const terms = text("terms");
  const partyAAmount = amount("partyAAmount");
  const partyBAmount = amount("partyBAmount");
  const total = amount("total");
  if (
    nonce === null ||
    !NONCE.test(nonce) ||
    partyA === null ||
    !ADDRESS.test(partyA) ||
    partyB === null ||
    (partyB !== "" && !ADDRESS.test(partyB)) ||
    partyASide === null ||
    partyBSide === null ||
    proposition === null ||
    quote === null ||
    terms === null ||
    partyAAmount === null ||
    partyBAmount === null ||
    total === null ||
    total !== partyAAmount + partyBAmount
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

export async function foldTicket(messages: FoldMessage[], ticket: string, now: Date): Promise<Folded | null> {
  const ordered = [...messages].sort((left, right) => left.seq - right.seq);
  let book: OpenBook | null = null;
  for (const message of ordered) {
    book = await reduce(book, message, ticket, now.getTime());
  }
  if (!book) return null;
  if (book.status === "Open" && now.getTime() >= book.expiresAt) book = { ...book, status: "Expired" };
  return {
    status: book.status,
    hash: book.hash,
    partyA: book.partyA,
    partyB: book.partyB,
    partyAAmount: book.fields.partyAAmount.toString(),
    partyBAmount: book.fields.partyBAmount.toString(),
    signedA: book.signedA,
    signedB: book.signedB,
  };
}

async function reduce(book: OpenBook | null, message: FoldMessage, ticket: string, now: number): Promise<OpenBook | null> {
  if (message.action === "offer") return offer(book, message, ticket);
  if (!book) return null;
  if (book.status === "Open" && now >= book.expiresAt) return { ...book, status: "Expired" };
  if (book.status === "Expired") return book;
  if (message.action === "accept") return accept(book, message);
  if (message.action === "paid") return paid(book, message);
  if (message.action === "dispute") return dispute(book, message);
  if (message.action === "settle") return settle(book, message);
  return book;
}

async function offer(book: OpenBook | null, message: FoldMessage, ticket: string): Promise<OpenBook | null> {
  if (book) return book;
  const fields = readTicketFields(message.fields);
  const expiresAt = typeof message.expiresAt === "string" ? Date.parse(message.expiresAt) : Number.NaN;
  if (!fields || ticketHash(fields) !== ticket || !Number.isFinite(expiresAt)) return null;
  if (!sameAddress(message.sender, fields.partyA)) return null;
  const signedA = await signed(fields, signatures(message), "A", fields.partyA);
  if (!signedA) return null;
  return {
    status: "Open",
    fields,
    hash: ticket,
    expiresAt,
    partyA: fields.partyA.toLowerCase(),
    partyB: fields.partyB === "" ? null : fields.partyB.toLowerCase(),
    signedA: true,
    signedB: false,
  };
}

async function accept(book: OpenBook, message: FoldMessage): Promise<OpenBook> {
  if (book.status !== "Open") return book;
  const fields = readTicketFields(message.fields);
  if (!fields || ticketHash(fields) !== book.hash) return book;
  const signers = signatures(message);
  const partyB = signers.find((item) => item.party === "B");
  if (!partyB || !ADDRESS.test(partyB.address)) return book;
  if (fields.partyB !== "" && !sameAddress(fields.partyB, partyB.address)) return book;
  if (!sameAddress(message.sender, partyB.address)) return book;
  const signedA = await signed(fields, signers, "A", fields.partyA);
  const signedB = await signed(fields, signers, "B", partyB.address);
  if (!signedA || !signedB) return book;
  return {
    ...book,
    status: "Accepted",
    partyB: partyB.address.toLowerCase(),
    signedA: true,
    signedB: true,
  };
}

function paid(book: OpenBook, message: FoldMessage): OpenBook {
  if (book.status !== "Accepted") return book;
  if (!isParty(book, message.sender)) return book;
  if (!present(message.txHash) || !present(message.amount) || !present(message.to)) return book;
  return { ...book, status: "Paid" };
}

function dispute(book: OpenBook, message: FoldMessage): OpenBook {
  if (book.status !== "Accepted" && book.status !== "Paid") return book;
  if (!isParty(book, message.sender)) return book;
  if (typeof message.question !== "string" || message.question.length === 0) return book;
  return { ...book, status: "Disputed" };
}

async function settle(book: OpenBook, message: FoldMessage): Promise<OpenBook> {
  if (book.status !== "Accepted" && book.status !== "Paid") return book;
  const owed = signatures(message).find((item) => item.party === "owed" && isParty(book, item.address));
  if (!owed) return book;
  const valid = await kernelEnvelopeSignatureValid({
    digest: hashTypedData({
      domain: { name: "Spitshake", version: "0.12", chainId: BASE_CHAIN_ID },
      types: SETTLEMENT_TYPES,
      primaryType: "Settlement",
      message: { hash: book.hash },
    }),
    chainId: BASE_CHAIN_ID,
    wallet: getAddress(owed.address),
    signature: owed.signature as Hex,
  });
  if (!valid) return book;
  return { ...book, status: "Settled" };
}

async function signed(fields: TicketFields, signers: Signature[], party: string, wallet: string): Promise<boolean> {
  const found = signers.find((item) => item.party === party && sameAddress(item.address, wallet));
  if (!found) return false;
  return ticketSignatureValid(fields, wallet, found.signature);
}

function signatures(message: FoldMessage): Signature[] {
  if (!Array.isArray(message.signatures)) return [];
  const parsed: Signature[] = [];
  for (const item of message.signatures) {
    if (item === null || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.party !== "string" || typeof raw.address !== "string" || typeof raw.signature !== "string") continue;
    parsed.push({ party: raw.party, address: raw.address, signature: raw.signature });
  }
  return parsed;
}

function isParty(book: OpenBook, wallet: string): boolean {
  return sameAddress(wallet, book.partyA) || (book.partyB !== null && sameAddress(wallet, book.partyB));
}

function sameAddress(left: string, right: string): boolean {
  if (!ADDRESS.test(left) || !ADDRESS.test(right)) return false;
  return left.toLowerCase() === right.toLowerCase();
}

function present(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}
