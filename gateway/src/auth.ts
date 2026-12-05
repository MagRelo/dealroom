/**
 * Resolve the caller to a wallet and a signer.
 * Owner tokens go through SessionSource. Agent headers are checked here:
 * signature, clock window, then the nonce insert, then SignerDirectory.
 * A thrown session or directory read is unavailable. It is not a rejection.
 */
import { agentRequestSigValid } from "@dealroom/protocol";
import { type Queryable, type Sql } from "./log";

export type Actor = {
  wallet: string;
  signer: string;
  kind: "owner" | "agent";
};

export type SessionSource = {
  verify(token: string, header?: (name: string) => string | null): Promise<{ wallet: string; signer: string } | null>;
};

export type SignerDirectory = {
  walletForSigner(signer: string): Promise<{ wallet: string } | null>;
  /** Local read. True when this key has a quorum row. It does not call Privy. */
  knownSigner?(signer: string): Promise<boolean>;
  /** Drop a cached positive so the next lookup reads Privy. */
  forgetSigner?(signer: string): void;
};

export async function sweepNonces(sql: Queryable, now: number): Promise<void> {
  await sql.query(`delete from dr_nonces where expires_at <= to_timestamp($1)`, [now]);
}

export type AuthCode = "unauthorized" | "stale_timestamp" | "replay" | "unavailable";

const CLOCK_WINDOW_SECONDS = 300;
const NONCE_TTL_SECONDS = 600;
const NONCE = /^[0-9a-f]{32}$/;

export async function resolveActor(
  sql: Sql,
  input: {
    method: string;
    path: string;
    body: string;
    header(name: string): string | null;
    sessions: SessionSource;
    signers: SignerDirectory;
    now: number;
  },
): Promise<{ actor: Actor } | { error: { code: AuthCode; message: string } }> {
  const authorization = input.header("authorization");
  if (authorization && /^bearer\s+/i.test(authorization)) {
    const token = authorization.replace(/^bearer\s+/i, "").trim();
    let session: { wallet: string; signer: string } | null;
    try {
      session = await input.sessions.verify(token, input.header);
    } catch {
      return { error: { code: "unavailable", message: "session lookup failed" } };
    }
    if (!session) return { error: { code: "unauthorized", message: "unknown session" } };
    return {
      actor: {
        wallet: session.wallet.toLowerCase(),
        signer: session.signer,
        kind: "owner",
      },
    };
  }

  const signer = input.header("x-dr-signer");
  const timestamp = input.header("x-dr-timestamp");
  const nonce = input.header("x-dr-nonce");
  const signature = input.header("x-dr-signature");
  if (!signer || !timestamp || !nonce || !signature) {
    return { error: { code: "unauthorized", message: "missing credential" } };
  }
  if (!NONCE.test(nonce) || !/^\d+$/.test(timestamp)) {
    return { error: { code: "unauthorized", message: "malformed agent credential" } };
  }
  if (
    !agentRequestSigValid({
      timestamp,
      nonce,
      method: input.method,
      path: input.path,
      body: input.body,
      signature,
      signer,
    })
  ) {
    return { error: { code: "unauthorized", message: "agent signature does not verify" } };
  }
  const skew = Math.abs(input.now - Number(timestamp));
  if (skew > CLOCK_WINDOW_SECONDS) {
    return { error: { code: "stale_timestamp", message: "timestamp is outside the 300 second window" } };
  }
  const known = input.signers.knownSigner
    ? await input.signers.knownSigner(signer)
    : await sql.transaction((tx) => agentKeyKnown(tx, signer));
  if (!known) return { error: { code: "unauthorized", message: "signer is not listed" } };

  try {
    await sql.transaction(async (tx) => {
      await tx.query(
        `insert into dr_nonces (nonce, signer, expires_at) values ($1, $2, to_timestamp($3))`,
        [nonce, signer.toLowerCase(), input.now + NONCE_TTL_SECONDS],
      );
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { error: { code: "replay", message: "nonce already used" } };
    }
    throw error;
  }

  let listed: { wallet: string } | null;
  try {
    listed = await input.signers.walletForSigner(signer);
  } catch {
    return { error: { code: "unavailable", message: "signer lookup failed" } };
  }
  if (!listed) return { error: { code: "unauthorized", message: "signer is not listed" } };
  return {
    actor: { wallet: listed.wallet.toLowerCase(), signer: signer.toLowerCase(), kind: "agent" },
  };
}

async function agentKeyKnown(sql: Queryable, signer: string): Promise<boolean> {
  const found = await sql.query(
    `select 1 from dr_endpoints where agent_public_key = $1 and quorum_id is not null`,
    [signer.toLowerCase()],
  );
  return found.rows.length > 0;
}

function isUniqueViolation(error: unknown): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === "23505";
}
