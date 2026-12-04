/**
 * The gateway process. Reads the environment, listens on PORT, and does not migrate.
 */
import https from "node:https";
import { pathToFileURL } from "node:url";
import { PrivyClient } from "@privy-io/node";
import { sweepNonces, type SessionSource, type SignerDirectory } from "./auth";
import { defaultAddressLookup, pinnedLookup, resolvePublicEndpoint } from "./endpoint-url";
import { gatewaySignerFromEnv } from "./gateway-signer";
import { settleReceipts } from "./receipt";
import { baseChain } from "./chain";
import { postgres } from "./db";
import { Deliverer } from "./deliver";
import { type Database } from "./http";
import { pimlicoGateway } from "./pimlico";
import { embeddedOwner, embeddedWalletId, privyDirectory, privySessions, type PrivyMemberApi } from "./privy-member";
import { userOpAuthorizationBytes } from "./privy-authorization";
import { privyQuorumSource } from "./privy-quorum";
import { privyWalletRpc } from "./privy-wallet";
import { serve } from "./serve";
import { NotifyHub } from "./subscribe";
import { type AuthorizationSource, type UserOpSigner } from "./strict-send";
import { type ChainReader } from "./user-op";
import { signUserOp, type WalletRpc } from "./wallet";

const DEFAULT_RPC = "https://mainnet.base.org";

export function gatewayDeps(input: {
  sql: Database;
  client: PrivyMemberApi;
  rpc: WalletRpc;
  appId?: string;
  pimlicoApiKey?: string;
  chain?: ChainReader;
  fetch?: typeof fetch;
}): {
  sessions: SessionSource;
  signers: SignerDirectory;
  quorums?: ReturnType<typeof privyQuorumSource> | undefined;
  preparer?: ReturnType<typeof pimlicoGateway>["preparer"];
  submitter?: ReturnType<typeof pimlicoGateway>["submitter"];
  authorization?: AuthorizationSource;
  userOpSigner?: UserOpSigner;
} {
  const signers = privyDirectory(input.sql, input.rpc, input.client);
  const sponsored = input.pimlicoApiKey
    ? pimlicoGateway({
        apiKey: input.pimlicoApiKey,
        chain: input.chain ?? baseChain(process.env.BASE_RPC_URL || DEFAULT_RPC),
        ownerFor: (wallet) => embeddedOwner(input.client, wallet),
        ...(input.fetch === undefined ? {} : { fetch: input.fetch }),
      })
    : undefined;
  return {
    sessions: privySessions(input.client),
    signers,
    ...(isPrivyClient(input.client) ? { quorums: privyQuorumSource(input.client) } : {}),
    ...(sponsored === undefined ? {} : { preparer: sponsored.preparer, submitter: sponsored.submitter }),
    ...(input.appId === undefined ? {} : { authorization: authorizationFor(input.client, input.appId) }),
    userOpSigner: userOpSignerFor(input.rpc, input.client),
  };
}

function authorizationFor(client: PrivyMemberApi, appId: string): AuthorizationSource {
  return {
    async bytesFor(request) {
      const walletId = await embeddedWalletId(client, request.wallet);
      if (!walletId) return null;
      return userOpAuthorizationBytes({
        appId,
        walletId,
        hash: request.hash,
        requestExpiryMs: request.expiresAtMs,
      });
    },
  };
}

function userOpSignerFor(rpc: WalletRpc, client: PrivyMemberApi): UserOpSigner {
  return {
    async signUserOp(request) {
      const walletId = await embeddedWalletId(client, request.wallet);
      if (!walletId) throw new Error("embedded wallet was not found");
      return signUserOp(rpc, {
        walletId,
        authorizationSignature: request.authorizationSignature,
        requestExpiryMs: request.requestExpiryMs,
        hash: request.digest,
      });
    },
  };
}

function isPrivyClient(client: PrivyMemberApi): client is PrivyClient {
  return client instanceof PrivyClient;
}

async function main(): Promise<void> {
  const databaseUrl = required("DATABASE_URL");
  const appId = required("PRIVY_APP_ID");
  const client = new PrivyClient({ appId, appSecret: required("PRIVY_APP_SECRET") });
  const db = postgres(databaseUrl);
  const rpc = privyWalletRpc(client);
  const hub = new NotifyHub(db);
  await hub.start();
  const wired = gatewayDeps({
    sql: db.sql,
    client,
    rpc,
    appId,
    ...(process.env.PIMLICO_API_KEY ? { pimlicoApiKey: process.env.PIMLICO_API_KEY } : {}),
    chain: baseChain(process.env.BASE_RPC_URL || DEFAULT_RPC),
  });
  const deliverer = new Deliverer(db, db.sql, wired.signers, postJson);
  await deliverer.start();
  const gateway = gatewaySignerFromEnv(process.env.GATEWAY_SIGNER_KEY);
  const port = Number(process.env.PORT ?? "8787");
  const server = await serve(
    { sql: db.sql, hub, ...wired, ...(gateway === undefined ? {} : { gateway }) },
    Number.isInteger(port) && port > 0 ? port : 8787,
    process.env.HOST || "127.0.0.1",
  );
  const settled = new Set<string>();
  if (gateway && wired.submitter?.payment) {
    const payment = wired.submitter.payment.bind(wired.submitter);
    const receiptTimer = setInterval(() => {
      void settleReceipts(db.sql, { payment, gateway, now: new Date(), skip: settled }).catch((error: unknown) => {
        console.error(`receipt check failed: ${error instanceof Error ? error.message : "unknown"}`);
      });
    }, 15_000);
    receiptTimer.unref();
  }
  const nonceTimer = setInterval(() => {
    void sweepNonces(db.sql, Math.floor(Date.now() / 1000)).catch((error: unknown) => {
      console.error(`nonce sweep failed: ${error instanceof Error ? error.message : "unknown"}`);
    });
  }, 60_000);
  nonceTimer.unref();
  console.log(`gateway listening on ${server.port}`);
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const DELIVERY_CAP = 64 * 1024;

async function postJson(url: string, body: string, signal: AbortSignal): Promise<void> {
  const endpoint = await resolvePublicEndpoint(url, defaultAddressLookup);
  if (endpoint === null) throw new Error("endpoint is not a public https url");
  const status = await pinnedPost(endpoint.href, endpoint.addresses, body, signal);
  if (status < 200 || status >= 300) throw new Error(`delivery status ${status}`);
}

function pinnedPost(href: string, addresses: readonly string[], body: string, signal: AbortSignal): Promise<number> {
  const target = new URL(href);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error: Error | null, status = 0) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(status);
    };
    const req = https.request(
      target,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-length": Buffer.byteLength(body),
        },
        lookup: pinnedLookup(addresses),
        signal,
      },
      (response) => {
        let seen = 0;
        let capped = false;
        response.on("data", (chunk: Buffer) => {
          seen += chunk.byteLength;
          if (seen > DELIVERY_CAP && !capped) {
            capped = true;
            response.destroy();
          }
        });
        response.on("error", (error) => {
          if (capped) finish(null, response.statusCode ?? 0);
          else finish(error);
        });
        response.on("end", () => finish(null, response.statusCode ?? 0));
        response.on("close", () => finish(null, response.statusCode ?? 0));
      },
    );
    req.on("error", (error) => finish(error));
    req.end(body);
  });
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  await main();
}
