# Next steps

What is left after the gateway in [architecture.md](architecture.md). This is not a second description of the running process. Decisions that are still open are in [open questions](../docs/open-questions.md).

## Expo app

`app/` is an Expo SDK 58 development build. The template screens are still in place, and product screens are not built. How to run it is in [Working on the phone app](../docs/expo.md). Until those screens exist, the phone is any client that presents a Privy access token and a speaker key. The app does not run in Expo Go.

- Login is passkey first, with email as the fallback. The phone speaker is a P-256 key in SecureStore, one per install, passed as `X-DR-Signer`.
- Rooms are `GET /rooms`, a paged catch-up, and the SSE subscribe.
- The grant screen shows the full public key and a short fingerprint before the owner adds that quorum as a signer in Privy.
- Scoring sends the words to the agent endpoint from the phone, and records the same tap on `dr_scores`. See [scores](../docs/scores.md).
- Revoke is `removeSigners` in the Expo SDK, then `POST /signers/revoke`.
- Voting: a per-group Semaphore identity on the phone, registered through the admin (`POST /groups/:groupId/tree/members`), a proof made natively, and `POST .../ballots` from the owner session. The gateway side of the first poll is built and tested. See [voting](../docs/voting.md).

## Live checks

None of these have been run. They are checks, not new design. V-2 blocks moving real funds. V-8 blocks the first real poll. The others confirm the wallet, revoke, and subscribe assumptions.

- **V-1.** A new Privy app provisions Kernel `0.3.1` with ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`. The wrap assumes that. If a new app provisions something else, stop and re-decide.
- **V-2.** One strict-send round trip: the caller signs the Privy `secp256k1_sign` bytes, the gateway forwards that signature, and Privy returns a signature of the user-op hash. Chat envelopes are not part of this check. They use the speaker's P-256 `sig`.
- **V-4.** Apple and Google Associated Domains for passkeys on the DealRoom domain. `loginWithPasskey` on a development build and a real device.
- **V-5.** The server-side Privy read of a wallet's signer list, including immediately after a removal.
- **V-6.** The gateway's bundler and paymaster on Base, through inclusion of one strict-send user operation.
- **V-7.** `LISTEN` / `NOTIFY` on one dedicated connection, and a revoke or member removal closing streams on a second process.
- **V-8.** A proof made on a phone (`SemaphoreReactNative`) verifies at the gateway's ballot ingest, including the left-aligned ASCII packing of `<vote>:<revision>` and the poll id. The gateway tests use proofs made with the JavaScript libraries.

## Later, by design

These are outside the first version on purpose. The design notes are already written.

- **Private channels.** Kind names, when that work starts, are `private-invite` and `private-accept`. See [communication](../docs/communication.md#optional-private-channels).
- **Phone push.** The first version relies on the open stream while the app is in use, and on the agent doing the reminding.
- **Richer polls.** Multiple options and ranked choice come after the binary poll proves the loop.

## Known edges in this build

- A `Disputed` ticket cannot be paid through the checker, and the gateway does not resolve a dispute. How a dispute resolves is [open question 2](../docs/open-questions.md#2-how-a-disputed-ticket-resolves).
- The process is one Node process. `dr`, `dr_revoke`, and `dr_member` are the seam for a second process, and a second process has not been run (V-7).
- The code assumes the Kernel validator in V-1. It does not read the validator on the deployed wallet.
