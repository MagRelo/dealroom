/**
 * The gateway process. Reads the environment, listens on PORT, and does not migrate.
 */
import { pathToFileURL } from "node:url";
import { PrivyClient } from "@privy-io/node";
import { getAddress } from "viem";
import { type SessionSource, type SignerDirectory } from "./auth";
import { baseChain } from "./chain";
import { postgres } from "./db";
import { Deliverer } from "./deliver";
import { type Database } from "./http";
import { pimlicoGateway } from "./pimlico";
import { embeddedOwner, embeddedWalletId, privyDirectory, privySessions, type PrivyMemberApi } from "./privy-member";
import { privyQuorumSource } from "./privy-quorum";
import { privyWalletRpc } from "./privy-wallet";
import { serve } from "./serve";
import { NotifyHub } from "./subscribe";
import { type EchoSigner, type UserOpSigner } from "./strict-send";
import { type ChainReader } from "./user-op";
import { signEnvelope, signUserOp, type WalletRpc } from "./wallet";

const DEFAULT_RPC = "https://mainnet.base.org";

export function gatewayDeps(input: {
  sql: Database;
  client: PrivyMemberApi;
  rpc: WalletRpc;
  authorizationKey?: string;
  pimlicoApiKey?: string;
  chain?: ChainReader;
  fetch?: typeof fetch;
}): {
  sessions: SessionSource;
  signers: SignerDirectory;
  quorums?: ReturnType<typeof privyQuorumSource> | undefined;
  preparer?: ReturnType<typeof pimlicoGateway>["preparer"];
  submitter?: ReturnType<typeof pimlicoGateway>["submitter"];
  echoSigner?: EchoSigner;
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
  const signing = input.authorizationKey ? signersFor(input.rpc, input.client, input.authorizationKey) : {};
  return {
    sessions: privySessions(input.client),
    signers,
    ...(isPrivyClient(input.client) ? { quorums: privyQuorumSource(input.client) } : {}),
    ...(sponsored === undefined ? {} : { preparer: sponsored.preparer, submitter: sponsored.submitter }),
    ...signing,
  };
}

function signersFor(rpc: WalletRpc, client: PrivyMemberApi, authorizationKey: string): {
  echoSigner: EchoSigner;
  userOpSigner: UserOpSigner;
} {
  return {
    echoSigner: {
      async signEcho(request) {
        const walletId = await embeddedWalletId(client, request.wallet);
        if (!walletId) throw new Error("embedded wallet was not found");
        return signEnvelope(rpc, {
          walletId,
          authorizationPrivateKey: authorizationKey,
          digest: request.digest,
          wallet: getAddress(request.wallet),
        });
      },
    },
    userOpSigner: {
      async signUserOp(request) {
        const walletId = await embeddedWalletId(client, request.wallet);
        if (!walletId) throw new Error("embedded wallet was not found");
        return signUserOp(rpc, {
          walletId,
          authorizationPrivateKey: authorizationKey,
          hash: request.digest,
        });
      },
    },
  };
}

function isPrivyClient(client: PrivyMemberApi): client is PrivyClient {
  return client instanceof PrivyClient;
}

async function main(): Promise<void> {
  const databaseUrl = required("DATABASE_URL");
  const client = new PrivyClient({ appId: required("PRIVY_APP_ID"), appSecret: required("PRIVY_APP_SECRET") });
  const db = postgres(databaseUrl);
  const rpc = privyWalletRpc(client);
  const hub = new NotifyHub(db);
  await hub.start();
  const wired = gatewayDeps({
    sql: db.sql,
    client,
    rpc,
    ...(process.env.PRIVY_AUTHORIZATION_KEY ? { authorizationKey: process.env.PRIVY_AUTHORIZATION_KEY } : {}),
    ...(process.env.PIMLICO_API_KEY ? { pimlicoApiKey: process.env.PIMLICO_API_KEY } : {}),
    chain: baseChain(process.env.BASE_RPC_URL || DEFAULT_RPC),
  });
  const deliverer = new Deliverer(db, db.sql, wired.signers, postJson);
  await deliverer.start();
  const port = Number(process.env.PORT ?? "8787");
  const server = await serve(
    { sql: db.sql, hub, ...wired },
    Number.isInteger(port) && port > 0 ? port : 8787,
    process.env.HOST || "127.0.0.1",
  );
  console.log(`gateway listening on ${server.port}`);
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

async function postJson(url: string, body: string, signal: AbortSignal): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    signal,
  });
  if (!response.ok) throw new Error(`delivery status ${response.status}`);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  await main();
}
