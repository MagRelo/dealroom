# P-256

The speaker curve follows Privy. An authorization key is a P-256 (`secp256r1`) keypair: a key quorum takes that public key, and Privy checks a P-256 signature on each request the quorum authorizes. The agent's speaker key is that key, so one keypair is the log signer and the quorum. See [delegation](../docs/delegation.md).

The phone and the gateway use the same curve. Every envelope `sig` verifies under it. They do not pick a curve of their own.

Wallet signatures stay on secp256k1, because the embedded wallet, Kernel, and Base use that curve. A speaker key cannot sign a user operation, and a wallet key cannot sign an envelope. The checks live in `protocol/` (`@noble/curves/p256`) and have no I/O.

## Keys

A speaker id is the uncompressed public key: `0x04` followed by x and y, 65 bytes. A compressed point is refused.

- **Phone.** One key per install. The private key stays in SecureStore. The id goes out as `X-DR-Signer`. A new install is a new speaker and a new chain. The gateway does not store the id.
- **Agent.** The agent generates the key and keeps the private key. The owner pastes the public key. The gateway creates a Privy key quorum of that one key. The same public key is `signer` on the log.
- **Gateway.** `GATEWAY_SIGNER_KEY` is the 32-byte private key. `GET /gateway` publishes the public key. That key signs send receipts, `poll-open`, `poll-closed`, `tree-change`, and `ballot`. A caller cannot post as it.

## Signatures

Three signatures, one curve. Envelope and agent-request checks accept either `s`.

1. **Envelope `sig`.** keccak256 of the RFC 8785 canonical envelope with `sig` removed. Sign that 32-byte hash with no further hash. The encoding is compact `r || s`, 64 bytes, hex. The phone, the agent, and the gateway use this on every envelope. See [envelope](api.md#envelope) and [communication](../docs/communication.md#envelope-and-hash-chaining).
2. **Agent request.** `X-DR-Signature` is P-256 with a SHA-256 prehash of the UTF-8 string `timestamp`, `nonce`, method, path, and the SHA-256 hex of the body, joined by newlines. The encoding is compact `r || s`, 64 bytes, hex. See [authentication](api.md#authentication).
3. **Privy authorization.** On strict-send confirm, an agent signs the SHA-256 of the raw `authorizationPayload` bytes. The encoding is DER, then base64. That is the signature Privy checks. The owner's confirm uses Privy's user signature (`generateAuthorizationSignature`) over the same bytes. The phone holds no authorization key. Privy then returns the embedded wallet's secp256k1 signature of the user-operation hash.

## Wallet curve

The embedded wallet and the Kernel account sign with secp256k1. A ticket signature is the Kernel wrap of that owner signature, so `ecrecover` returns the embedded owner. The strict send asks Privy for `secp256k1_sign` of the user-operation hash. The gateway holds no key for that signature. See [architecture](architecture.md#one-off-settlement-checker-temporary).

## Elsewhere

Voting uses a Semaphore identity: one random secret per group, in SecureStore. It is a separate secret from the speaker key. Room bodies are stored in the clear. A later private channel, if one is built, uses P-256 ECDH with these speaker keys. That exchange is [open question 11](../docs/open-questions.md#11-private-channel-key-exchange).
