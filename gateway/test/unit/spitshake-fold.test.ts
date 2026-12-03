import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { getAddress, type Hex } from "viem";
import {
  BASE_CHAIN_ID,
  KERNEL_DOMAIN_NAME,
  KERNEL_DOMAIN_VERSION,
  kernelWalletAddress,
  wrapKernelSignature,
} from "@dealroom/protocol";
import { strictSendPayment } from "../../src/strict-send";
import {
  canonicalTicket,
  foldTicket,
  readTicketFields,
  ticketDigest,
  ticketHash,
  type FoldMessage,
  type TicketFields,
} from "../../src/spitshake-fold";

const VECTOR =
  '{"nonce":"5f1e0c9a2b7d4e3f8a6c1b0d9e2f7a4c","partyA":"0x1111111111111111111111111111111111111111","partyAAmount":1000000,"partyASide":"YES","partyB":"","partyBAmount":8000000,"partyBSide":"NO","proposition":"Mitchell finishes Top 10.","quote":"9","terms":"Ties count. Official finish. Expires at the event start.","total":9000000}';

test("the published 0.12 line hashes to ref 5bc2e4902192", () => {
  const fields = readTicketFields(JSON.parse(VECTOR) as unknown);
  assert.ok(fields);
  assert.equal(canonicalTicket(fields), VECTOR);
  assert.equal(ticketHash(fields), "5bc2e49021929c50121b9e9d07599df02ad2696d1139d5f82a923c1c1c26904d");
  assert.equal(ticketHash(fields).slice(0, 12), "5bc2e4902192");
});

test("offer and accept fold to Accepted, and a bad wrap does not", async () => {
  const alice = member();
  const bob = member();
  const fields = ticket(alice.wallet);
  const offer = await message(alice, fields, "offer", 1, "2027-01-01T00:00:00.000Z");
  const accept = await message(bob, fields, "accept", 2, "2027-01-01T00:00:00.000Z", offer.signatures);
  const now = new Date("2026-06-01T00:00:00.000Z");

  const accepted = await foldTicket([offer.message, accept.message], ticketHash(fields), now);
  assert.equal(accepted?.status, "Accepted");
  assert.equal(accepted?.partyB, bob.wallet);
  assert.equal(accepted?.signedA, true);
  assert.equal(accepted?.signedB, true);

  const tampered = { ...accept.message, signatures: tamper(accept.message.signatures) };
  const open = await foldTicket([offer.message, tampered], ticketHash(fields), now);
  assert.equal(open?.status, "Open");
  assert.equal(open?.signedB, false);
});

test("a clock past expiresAt expires an open offer", async () => {
  const alice = member();
  const fields = ticket(alice.wallet);
  const offer = await message(alice, fields, "offer", 1, "2020-01-01T00:00:00.000Z");
  const folded = await foldTicket([offer.message], ticketHash(fields), new Date("2026-06-01T00:00:00.000Z"));
  assert.equal(folded?.status, "Expired");
});

test("paid and dispute move an accepted ticket", async () => {
  const alice = member();
  const bob = member();
  const fields = ticket(alice.wallet);
  const offer = await message(alice, fields, "offer", 1, "2027-01-01T00:00:00.000Z");
  const accept = await message(bob, fields, "accept", 2, "2027-01-01T00:00:00.000Z", offer.signatures);
  const now = new Date("2026-06-01T00:00:00.000Z");
  const paid: FoldMessage = {
    seq: 3,
    sender: alice.wallet,
    action: "paid",
    txHash: `0x${"ab".repeat(32)}`,
    amount: "1000000",
    to: bob.wallet,
  };
  const disputed: FoldMessage = { seq: 3, sender: bob.wallet, action: "dispute", question: "Did he finish top 10?" };

  assert.equal((await foldTicket([offer.message, accept.message, paid], ticketHash(fields), now))?.status, "Paid");
  assert.equal((await foldTicket([offer.message, accept.message, disputed], ticketHash(fields), now))?.status, "Disputed");
});

test("a strict-send echo marks an accepted ticket paid", async () => {
  const alice = member();
  const bob = member();
  const fields = ticket(alice.wallet);
  const offer = await message(alice, fields, "offer", 1, "2027-01-01T00:00:00.000Z");
  const accept = await message(bob, fields, "accept", 2, "2027-01-01T00:00:00.000Z", offer.signatures);
  const now = new Date("2026-06-01T00:00:00.000Z");
  const hash = ticketHash(fields);
  const payment = strictSendPayment({
    kind: "strict-send",
    ticketHash: `0x${hash}`,
    amount: "1000000",
    counterparty: bob.wallet,
    userOpHash: `0x${"ce".repeat(32)}`,
  });
  assert.ok(payment);
  assert.equal(payment.txHash, `0x${"ce".repeat(32)}`);
  const echo: FoldMessage = { seq: 3, sender: alice.wallet, ...payment };
  assert.equal((await foldTicket([offer.message, accept.message, echo], hash, now))?.status, "Paid");

  const unpaid = strictSendPayment({
    kind: "strict-send",
    amount: "1000000",
    counterparty: bob.wallet,
  });
  assert.equal(unpaid, null);
  assert.equal((await foldTicket([offer.message, accept.message], hash, now))?.status, "Accepted");
});

function member() {
  const account = privateKeyToAccount(generatePrivateKey());
  const checksum = kernelWalletAddress(account.address);
  return { account, checksum, wallet: checksum.toLowerCase() };
}

function ticket(partyA: string): TicketFields {
  return {
    nonce: "ab".repeat(16),
    partyA,
    partyAAmount: 1_000_000n,
    partyASide: "YES",
    partyB: "",
    partyBAmount: 2_000_000n,
    partyBSide: "NO",
    proposition: "Mitchell finishes Top 10.",
    quote: "9",
    terms: "Ties count.",
    total: 3_000_000n,
  };
}

async function signTicket(who: ReturnType<typeof member>, fields: TicketFields): Promise<string> {
  return wrapKernelSignature(
    await who.account.signTypedData({
      domain: {
        name: KERNEL_DOMAIN_NAME,
        version: KERNEL_DOMAIN_VERSION,
        chainId: BASE_CHAIN_ID,
        verifyingContract: getAddress(who.checksum),
      },
      types: { Kernel: [{ name: "hash", type: "bytes32" }] },
      primaryType: "Kernel",
      message: { hash: ticketDigest(fields) },
    }),
  );
}

async function message(
  who: ReturnType<typeof member>,
  fields: TicketFields,
  action: "offer" | "accept",
  seq: number,
  expiresAt: string,
  prior: FoldMessage["signatures"] = [],
) {
  const signature = await signTicket(who, fields);
  const signatures = [...(Array.isArray(prior) ? prior : []), { party: action === "offer" ? "A" : "B", address: who.wallet, signature }];
  const message: FoldMessage = { seq, sender: who.wallet, action, fields, signatures, expiresAt };
  return { message, signatures };
}

function tamper(signatures: FoldMessage["signatures"]): FoldMessage["signatures"] {
  if (!Array.isArray(signatures)) return signatures;
  return signatures.map((item) => {
    if (item === null || typeof item !== "object" || !("party" in item) || item.party !== "B") return item;
    const signature = String((item as { signature: string }).signature);
    const last = signature.endsWith("0") ? "1" : "0";
    return { ...(item as object), signature: `${signature.slice(0, -1)}${last}` as Hex };
  });
}
