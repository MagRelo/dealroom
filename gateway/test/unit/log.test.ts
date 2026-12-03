import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { p256 } from "@noble/curves/p256";
import { PGlite } from "@electric-sql/pglite";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { getAddress, hexToBytes, toHex, type Hex } from "viem";
import {
  BASE_CHAIN_ID,
  KERNEL_DOMAIN_NAME,
  KERNEL_DOMAIN_VERSION,
  envelopeHash,
  kernelWalletAddress,
  wrapKernelSignature,
} from "@dealroom/protocol";
import { appendMessage, constraintCode, type AppendResult, type Sql } from "../../src/log";

const schema = readFileSync(resolve(import.meta.dirname, "../../sql/001_log.sql"), "utf8");

let db: PGlite;
let groupCount = 0;

before(async () => {
  db = new PGlite();
  await db.exec(schema);
});

after(async () => {
  await db.close();
});

function nextGroup(): string {
  groupCount += 1;
  return `grp_${groupCount.toString(16).padStart(16, "0")}`;
}

function identity() {
  const secret = p256.utils.randomPrivateKey();
  const signer = toHex(p256.getPublicKey(secret, false));
  const account = privateKeyToAccount(generatePrivateKey());
  const wallet = kernelWalletAddress(account.address);
  return { secret, signer, account, wallet };
}

async function signed(input: {
  secret: Uint8Array;
  signer: string;
  account: ReturnType<typeof privateKeyToAccount>;
  wallet: Hex;
  groupId: string;
  room: string;
  signerSeq: number;
  prevSelf: string | null;
  body?: Record<string, unknown>;
}) {
  const envelope: Record<string, unknown> = {
    v: 1,
    groupId: input.groupId,
    room: input.room,
    wallet: input.wallet.toLowerCase(),
    signer: input.signer,
    signerSeq: input.signerSeq,
    prevSelf: input.prevSelf,
    seen: input.prevSelf === null ? [] : [input.prevSelf],
    ts: "2026-12-03T14:00:00.000Z",
    body: input.body ?? { kind: "chat", text: "hi" },
  };
  const hash = envelopeHash(envelope);
  envelope.speakerSig = toHex(
    p256.sign(hexToBytes(hash), input.secret, { prehash: false }).toBytes("compact"),
  );
  envelope.sig = wrapKernelSignature(
    await input.account.signTypedData({
      domain: {
        name: KERNEL_DOMAIN_NAME,
        version: KERNEL_DOMAIN_VERSION,
        chainId: BASE_CHAIN_ID,
        verifyingContract: getAddress(input.wallet),
      },
      types: { Kernel: [{ name: "hash", type: "bytes32" }] },
      primaryType: "Kernel",
      message: { hash },
    }),
  );
  return envelope;
}

async function seed(wallets: string[]): Promise<string> {
  const groupId = nextGroup();
  await db.query(`insert into dr_groups (group_id, admin_wallet) values ($1, $2)`, [
    groupId,
    wallets[0]?.toLowerCase() ?? `0x${"00".repeat(20)}`,
  ]);
  for (const wallet of wallets) {
    await db.query(`insert into dr_members (group_id, wallet) values ($1, $2)`, [
      groupId,
      wallet.toLowerCase(),
    ]);
  }
  return groupId;
}

async function rows(groupId: string): Promise<number> {
  const result = await db.query<{ n: number }>(
    `select count(*)::int as n from dr_messages where group_id = $1`,
    [groupId],
  );
  return result.rows[0]?.n ?? 0;
}

function code(result: AppendResult): string {
  return "error" in result ? result.error.code : "ok";
}

describe("log append", { timeout: 60_000 }, () => {
  test("appends a first envelope and the next one in the chain", async () => {
    const who = identity();
    const groupId = await seed([who.wallet]);
    const first = await signed({ ...who, groupId, room: "main", signerSeq: 1, prevSelf: null });
    const opened = await appendMessage(db as Sql, {
      groupId,
      room: "main",
      envelope: first,
      actor: { wallet: who.wallet, signer: who.signer },
    });
    assert.ok(!("error" in opened));
    if ("error" in opened) return;
    assert.equal(opened.seq, 1);
    assert.equal(opened.hash, envelopeHash(first));

    const second = await signed({
      ...who,
      groupId,
      room: "main",
      signerSeq: 2,
      prevSelf: opened.hash,
    });
    const chained = await appendMessage(db as Sql, {
      groupId,
      room: "main",
      envelope: second,
      actor: { wallet: who.wallet, signer: who.signer },
    });
    assert.ok(!("error" in chained));
    assert.equal(await rows(groupId), 2);
  });

  test("rejects each append failure without inserting a row", async () => {
    const who = identity();
    const groupId = await seed([who.wallet]);
    const actor = { wallet: who.wallet, signer: who.signer };
    const room = "main";
    const valid = () => signed({ ...who, groupId, room, signerSeq: 1, prevSelf: null });

    const malformed = await valid();
    malformed.v = 2;
    assert.equal(code(await appendMessage(db as Sql, { groupId, room, envelope: malformed, actor })), "invalid_envelope");

    const badSig = await valid();
    badSig.sig = "0x00";
    assert.equal(code(await appendMessage(db as Sql, { groupId, room, envelope: badSig, actor })), "invalid_sig");

    const mismatched = await valid();
    assert.equal(
      code(
        await appendMessage(db as Sql, {
          groupId,
          room,
          envelope: mismatched,
          actor: { wallet: who.wallet, signer: `0x04${"22".repeat(64)}` },
        }),
      ),
      "wrong_signer",
    );

    const outsider = identity();
    const outsiderGroup = await seed([who.wallet]);
    const notMember = await signed({
      ...outsider,
      groupId: outsiderGroup,
      room,
      signerSeq: 1,
      prevSelf: null,
    });
    assert.equal(
      code(
        await appendMessage(db as Sql, {
          groupId: outsiderGroup,
          room,
          envelope: notMember,
          actor: { wallet: outsider.wallet, signer: outsider.signer },
        }),
      ),
      "not_member",
    );

    const left = `0x${"11".repeat(20)}`;
    const right = `0x${"22".repeat(20)}`;
    const dm = `dm:${left}:${right}`;
    const unwritable = await signed({ ...who, groupId, room: dm, signerSeq: 1, prevSelf: null });
    assert.equal(code(await appendMessage(db as Sql, { groupId, room: dm, envelope: unwritable, actor })), "unknown_room");

    const opened = await appendMessage(db as Sql, { groupId, room, envelope: await valid(), actor });
    assert.ok(!("error" in opened));
    const gap = await signed({ ...who, groupId, room, signerSeq: 1, prevSelf: null });
    const gapped = await appendMessage(db as Sql, { groupId, room, envelope: gap, actor });
    assert.equal(code(gapped), "seq_gap");

    const skipped = await signed({
      ...who,
      groupId,
      room,
      signerSeq: 2,
      prevSelf: `0x${"cd".repeat(32)}`,
    });
    assert.equal(code(await appendMessage(db as Sql, { groupId, room, envelope: skipped, actor })), "prev_mismatch");

    const unsigned = await signed({
      ...who,
      groupId,
      room,
      signerSeq: 2,
      prevSelf: "error" in opened ? null : opened.hash,
    });
    delete unsigned.speakerSig;
    const missing = await appendMessage(db as Sql, { groupId, room, envelope: unsigned, actor });
    assert.equal(code(missing), "missing_speaker_sig");

    const forged = await signed({
      ...who,
      groupId,
      room,
      signerSeq: 2,
      prevSelf: "error" in opened ? null : opened.hash,
    });
    forged.speakerSig = `0x${"ab".repeat(64)}`;
    assert.equal(code(await appendMessage(db as Sql, { groupId, room, envelope: forged, actor })), "invalid_speaker_sig");

    const huge = await signed({
      ...who,
      groupId,
      room,
      signerSeq: 2,
      prevSelf: "error" in opened ? null : opened.hash,
      body: { kind: "chat", text: "a".repeat(2001) },
    });
    assert.equal(code(await appendMessage(db as Sql, { groupId, room, envelope: huge, actor })), "body_too_large");
    assert.equal(await rows(groupId), 1);
  });

  test("the lock lets one of two same-head appends insert", async () => {
    const who = identity();
    const groupId = await seed([who.wallet]);
    const envelope = await signed({ ...who, groupId, room: "main", signerSeq: 1, prevSelf: null });
    const actor = { wallet: who.wallet, signer: who.signer };
    const [first, second] = await Promise.all([
      appendMessage(db as Sql, { groupId, room: "main", envelope, actor }),
      appendMessage(db as Sql, { groupId, room: "main", envelope, actor }),
    ]);
    const codes = [code(first), code(second)].sort();
    assert.deepEqual(codes, ["ok", "seq_gap"]);
    assert.equal(await rows(groupId), 1);
  });

  test("a conflicting hash insert maps to duplicate_hash", async () => {
    const who = identity();
    const groupId = await seed([who.wallet]);
    const envelope = await signed({ ...who, groupId, room: "main", signerSeq: 1, prevSelf: null });
    const hash = envelopeHash(envelope).slice(2);
    await db.query(
      `insert into dr_messages (group_id, room, wallet, signer, signer_seq, hash, envelope)
       values ($1, 'main', $2, 'dummy', 1, decode($3, 'hex'), '{}'::jsonb)`,
      [groupId, who.wallet.toLowerCase(), hash],
    );
    const result = await appendMessage(db as Sql, {
      groupId,
      room: "main",
      envelope,
      actor: { wallet: who.wallet, signer: who.signer },
    });
    assert.equal(code(result), "duplicate_hash");
    assert.equal(await rows(groupId), 1);
  });

  test("a conflicting signer sequence maps to duplicate_seq", async () => {
    const groupId = nextGroup();
    const hashA = "aa".repeat(32);
    const hashB = "bb".repeat(32);
    const insert = (hash: string) =>
      db.query(
        `insert into dr_messages (group_id, room, wallet, signer, signer_seq, hash, envelope)
         values ($1, 'main', $2, 'signer', 1, decode($3, 'hex'), '{}'::jsonb)`,
        [groupId, `0x${"ab".repeat(20)}`, hash],
      );
    await insert(hashA);
    await assert.rejects(insert(hashB), (error: unknown) => constraintCode(error) === "duplicate_seq");
  });

  test("hashtext of the append lock key is stable", async () => {
    const key = ["grp_0123456789abcdef", "main", `0x04${"11".repeat(64)}`];
    const read = () =>
      db.query<{ h: number }>(`select hashtext($1 || '/' || $2 || '/' || $3) as h`, key);
    const first = await read();
    const second = await read();
    assert.equal(first.rows[0]?.h, second.rows[0]?.h);
    assert.equal(typeof first.rows[0]?.h, "number");
  });
});
