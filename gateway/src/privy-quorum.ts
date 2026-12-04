/**
 * Privy adapter for QuorumSource. The agent key is an uncompressed P-256
 * point. Privy wants that point as a base64 SPKI public key.
 */
import { type PrivyClient } from "@privy-io/node";
import { type QuorumSource } from "./quorum";

const SPKI_PREFIX = Buffer.from("3059301306072a8648ce3d020106082a8648ce3d030107034200", "hex");

type PrivyQuorumApi = {
  keyQuorums(): {
    create(body: { authorization_threshold?: number; public_keys?: string[] }): Promise<{ id: string }>;
  };
};

const privyQuorumApiOk: PrivyClient extends PrivyQuorumApi ? true : never = true;
void privyQuorumApiOk;

export function p256SpkiBase64(publicKey: string): string {
  return Buffer.concat([SPKI_PREFIX, Buffer.from(publicKey.slice(2), "hex")]).toString("base64");
}

export function privyQuorumSource(client: PrivyQuorumApi): QuorumSource {
  return {
    async createKeyQuorum(publicKey) {
      const created = await client.keyQuorums().create({
        authorization_threshold: 1,
        public_keys: [p256SpkiBase64(publicKey)],
      });
      return { quorumId: created.id };
    },
  };
}
