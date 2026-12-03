/**
 * Creates the Privy key quorum for an agent public key.
 * The route checks the key is free before it asks. Tests pass a fake.
 */
export type QuorumSource = {
  createKeyQuorum(publicKey: string): Promise<{ quorumId: string }>;
};
