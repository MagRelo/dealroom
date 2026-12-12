# Next steps

What is left after the gateway in [architecture.md](architecture.md). This is not a second description of the running process.

## Expo app

`app/` has no source. The phone is any client that presents a Privy access token and a speaker key. The app itself is still to build, as a development build. It does not run in Expo Go.

- Login is passkey first, with email as the fallback. The phone speaker is a P-256 key in SecureStore, one per install, passed as `X-DR-Signer`.
- Rooms are `GET /rooms`, a paged catch-up, and the SSE subscribe.
- The grant screen shows the full public key and a short fingerprint before the owner adds that quorum as a signer in Privy.
- Scoring sends the words to the agent endpoint from the phone, and records the same tap on `dr_scores`. See [scores](../docs/scores.md).
- Revoke is `removeSigners` in the Expo SDK, then `POST /signers/revoke`.

Two things are still open around this piece. Passkey login needs Apple and Google Associated Domains on the DealRoom domain, and that has not been run on a device (V-4 below). What the agent is supposed to do in the demonstration, and how much human time it takes, is still a product question. See [open questions](../docs/open-questions.md#still-open-product).

## Live checks

None of these have been run. They are checks, not new design. V-2 blocks moving real funds. The others block treating the wallet, revoke, and subscribe assumptions as confirmed.

- **V-1.** A new Privy app provisions Kernel `0.3.1` with ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`. The wrap assumes that. If a new app provisions something else, stop and re-decide.
- **V-2.** One strict-send round trip: the caller signs the Privy `secp256k1_sign` bytes, the gateway forwards that signature, and Privy returns a signature of the user-op hash. Chat envelopes are not part of this check. They use the speaker's P-256 `sig`.
- **V-4.** Apple and Google Associated Domains for passkeys on the DealRoom domain. `loginWithPasskey` on a development build and a real device.
- **V-5.** The server-side Privy read of a wallet's signer list, including immediately after a removal.
- **V-6.** The gateway's bundler and paymaster on Base, through inclusion of one strict-send user operation.
- **V-7.** `LISTEN` / `NOTIFY` on one dedicated connection, and a revoke or member removal closing streams on a second process.

Privy's older delegated-actions API is not used, so there is nothing to verify there.

## Deferred

Do not build these yet. The questions are already written.

- **Private channels.** Key exchange is unspecified. Kind names, when that work starts, are `private-invite` and `private-accept`. See [communication](../docs/communication.md#optional-private-channels).
- **Polls.** How a poll is announced on the log, who writes the membership tree, whether to checkpoint a poll room's head hash on Base, and whether ballot ingest hides source IPs. WebAuthn PRF for the voting identity, and an offchain `verifyProof`, wait with this work. See [voting](../docs/voting.md) and [open questions](../docs/open-questions.md#still-open-voting).
- **Phone push.** Not specified.

## Underspecified in this build

- A `Disputed` ticket cannot be paid, and nothing here resolves a dispute. Polls were the way out, and they are deferred.
- The process is one Node process. `dr`, `dr_revoke`, and `dr_member` are the seam for a second process, and a second process has not been run.
- The code assumes the Kernel validator in V-1. It does not read the validator on the deployed wallet, and it will not notice a different one.
