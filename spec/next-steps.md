# Next steps

The phone app, in the order to build it. The gateway in [architecture.md](architecture.md) already runs the log, delegation, scores, the strict send, and the first poll. `app/` is the Expo SDK 58 development build. [Session](#1-session), [speaker](#2-speaker), [rooms](#3-rooms), [membership](#4-membership), [grant and revoke](#5-grant-and-revoke), and [review](#6-review) are built: email login, this install's P-256 key, rooms and Account on a bottom bar, a live thread, members for a group this wallet admins, connect and revoke one agent, a client that sends the access token and `X-DR-Signer`, and scores for that agent's actions. How to run it is in [Working on the phone app](../docs/expo.md). The app does not run in Expo Go.

Each chunk sits on the one before it. A chunk is done when the simulator does what that chunk names, against the gateway from `npm run dev`. [Settle](#7-settle) is next. Decisions that are still open stay in [open questions](../docs/open-questions.md). Where a chunk has to pick, it follows the suggested default named there.

Leave `npm run reset-project` alone. Installing a native module, or changing a native field in `app.json`, means the next `npm run dev` compiles the iOS app again.

## Chunks

1. [Session](#1-session). Built. Privy login and a client that can call the gateway.
2. [Speaker](#2-speaker). Built. This install's P-256 key, on every owner call.
3. [Rooms](#3-rooms). Built. The list, the thread, catch-up, and the live stream.
4. [Membership](#4-membership). Built. Add or remove a wallet, for a group this wallet admins.
5. [Grant and revoke](#5-grant-and-revoke). Built. Connect an agent, then remove it.
6. [Review](#6-review). Built. Score one action; read `GET /scores/summary`.
7. [Settle](#7-settle). The owner confirms one strict send.
8. [Voting](#8-voting). The identity, the proof, and the ballot.

### 1. Session

Home is email login, then a client that sends the access token. The only method is `useLoginWithEmail`: send a code, then sign in with the code. The screen does not ask for funds, an agent, or contacts. Passkey login is later, if it is needed. See [identity](../docs/identity.md#login).

`@privy-io/expo` and `expo-secure-store` are installed. `app/index.ts` loads Privy's polyfills, then Expo Router. `app/src/privy-config.ts` reads `EXPO_PUBLIC_PRIVY_APP_ID` and `EXPO_PUBLIC_PRIVY_CLIENT_ID` from `app/.env`. `app/src/app/_layout.tsx` wraps the stack in `PrivyProvider` when both are set. Missing names show `MissingPrivyConfig` and skip the provider. The app secret stays in the gateway's environment. `app/src/gateway.ts` uses `EXPO_PUBLIC_GATEWAY_ORIGIN`, default `http://127.0.0.1:8787`. An owner call sends `Authorization: Bearer` and `X-DR-Signer`. A public call sends neither.

The Kernel smart wallet address is the member (`smart_wallet` in `linked_accounts`). The embedded wallet address is the Ethereum embedded wallet. Both come from `app/src/wallets.ts`. Home (`app/src/app/index.tsx`) shows both after login. `GET /gateway` is public: a 200 shows the gateway speaker, a 503 with `not_configured` is when `GATEWAY_SIGNER_KEY` is unset. The speaker id and `GET /rooms` are [speaker](#2-speaker).

**Done.** A simulator session is signed in with email, both addresses are on screen, and `GET /gateway` returns the gateway speaker (or `503` `not_configured` when `GATEWAY_SIGNER_KEY` is unset).

### 2. Speaker

One P-256 key for this install. The private key is 64 lowercase hex characters in SecureStore as `dr.speaker.secret`, `AFTER_FIRST_UNLOCK`. The speaker id is the uncompressed public key, `0x04` plus 128 hex characters. A new install, or a corrupt stored value, is a new speaker and a new chain. The id is not registered anywhere. Every owner call sends it as `X-DR-Signer`. See [decisions](../docs/decisions.md) on the phone speaker key.

`app/` depends on `@dealroom/protocol`. `protocol/package.json` exports `./envelope`. Metro watches `protocol/` in `app/metro.config.js` and resolves `@dealroom/protocol/envelope`, not the Kernel barrel. `generateSpeakerSecret`, `speakerIdFromSecret`, `signEnvelopeHash`, and `signEnvelope` live in `protocol/src/envelope.ts`. `app/src/speaker.ts` is `getSpeaker()`: load or create the secret, derive the id, wrap `signEnvelope`. `gatewayFetch` sends `X-DR-Signer` only when it has a token.

`signEnvelope` builds the next append: `signerSeq` one past `head`, `prevSelf` that hash, or `signerSeq` 1 and `prevSelf` null on the first. `seen` may be empty. `ts` is ISO-8601 UTC. `wallet` is the Kernel address, lowercased. `signer` is this speaker id. `sig` is compact `r || s` over `envelopeHash`, `prehash: false`. The pinned vector is `a pinned speaker signs the first envelope and the next` in `protocol/test/envelope.test.ts`.

Home shows this install's speaker id, public `GET /gateway`, and owner `GET /rooms`. A 200 with zero rooms is success.

**Done.** A simulator session shows the speaker id, `GET /rooms` returns 200 with this speaker id on the request, and the sign function reproduces the protocol vector.

### 3. Rooms

Built. NativeTabs and Explore are gone. `app/src/app/_layout.tsx` is Privy plus an Expo Router `Stack` with the native header off. Signed-in Rooms and Account sit on a bottom bar (`app/src/components/app-nav.tsx`). The bar is hidden on login, on a thread, and on members (`/group`). Unsigned Home is email login. Signed Home is `GET /rooms`. Account (`app/src/app/account.tsx`) is Profile (keys behind expand), Agents, and Scores. The thread is `app/src/app/room/[groupId]/[room].tsx`. The `room` path segment is `encodeURIComponent` so `dm:` / `poll:` colons survive; the screen decodes it.

`GET /rooms` is the list: each group room (`main`), and a `dm:` room only after that pair has a message. Poll rooms are not on this list. A group room with `head: null` is still listed. There is no group-list route. **Create room** is **Add room** on the rooms list, which opens a name field and `POST /groups` with `{ "name" }`. The group room in the list uses that name. A group created without one still shows `main`. The empty list says “No rooms yet. Create a room.” Each room includes `adminWallet` from `dr_groups.admin_wallet`. Who is admin is that field, not SecureStore. Each created group id is still written to SecureStore as `dr.admin.groups` (`app/src/admin-groups.ts`); that write is leftover and is not the Members gate. Pull-to-refresh and refresh on focus. Live “second client sees it” is the thread stream, not the list.

`app/src/gateway.ts` `gatewayFetch` sends `method` and an optional JSON string `body`. `gatewaySubscribe` is not that helper: it uses `import { fetch } from 'expo/fetch'`, `accept: text/event-stream`, and `Last-Event-ID`, then reads `response.body` with a `ReadableStream` reader. `app/src/sse.ts` splits on `\n\n`, ignores `: ping`, treats a missing event as `message` (`id` is log `seq`, `data` is the envelope JSON, no hash), and treats `event: removed` and `event: revoked` as end-of-stream. Room HTTP paths are `/groups/${groupId}/rooms/${encodeURIComponent(room)}/{messages,subscribe}`.

Opening a room caches `GET /gateway` for the gateway speaker, pages `GET .../messages?after=` (limit 100) until a short page, merges by `seq`, then holds `GET .../subscribe` from the last `seq`. New `id`s append; duplicates drop. On `removed` or 403 `not_member`, pop back to the list. This speaker's chain head is not `rooms[].head`. Scan loaded rows where `envelope.signer` is this speaker; `head = { signerSeq, hash }` from that row (GET wrapper `hash`, or `envelopeHash` on SSE). None → `head: null` (`signerSeq` 1, `prevSelf` null). Keep the last successful POST `{ signerSeq, hash }`. On 409 `seq_gap` / `prev_mismatch`, rescan and retry once.

The composer posts a signed `{ kind: "chat", text }` envelope on `main` and `dm:` (`text.length` in 1…2000). `wallet` is the Kernel address. `poll:` has no composer. Before attributing a row, `envelopeHash` + `envelopeSigValid` from `@dealroom/protocol/envelope`. Invalid `sig` is not shown as that speaker. Fingerprint: strip `0x`, first 8 and last 8 hex of `signer`. Gateway speaker rows render by `body.kind`: `poll-open`, `poll-closed`, `tree-change`, `ballot` use `body.text`; `send-receipt` shows ticket/amount/counterparty. A ballot does not name a voter. Any other signer is `body.text` plus the fingerprint.

**Done.** This phone creates a group and posts in `main`. A second client in that group sees the post without a reload (open subscribe). Relaunching the app pages the same history. Explore / NativeTabs are gone. Session is Account on the bottom bar (and login on the list when unsigned).

### 4. Membership

Built. `GET /rooms` includes `adminWallet` (`dr_groups.admin_wallet`) on every room in that group. Members is on the room page (`app/src/app/room/[groupId]/[room].tsx`) when that value matches this Kernel address (`app/src/rooms.ts` `isGroupAdmin`). The rooms list has no Members control. `adminGroupIds` is not consulted. A new install of the same wallet still sees Members.

The screen is `app/src/app/group/[groupId].tsx`. Native header off, same as rooms and thread. In-screen **Room** back, plus top safe area. Members opens from a room, so back returns there. On open, `GET /rooms` and take `members` from the `main` row for this `groupId`. Refresh on focus. If this wallet is not `adminWallet`, pop back.

Each wallet: fingerprint plus the full address, selectable. This wallet has no Remove (the API would still delete `dr_members` and leave `admin_wallet` pointing at a non-member). Other wallets: **Remove** → `DELETE /groups/${groupId}/members/${wallet}` with lowercase `0x` plus 40 hex. Paste plus **Add** → `POST /groups/${groupId}/members` with `{ "wallet" }`. Accept `0x` plus 40 hex (any case), send lowercase so an EIP-55 checksum cannot 400. Duplicate insert is 200; refresh the list. `400` `invalid_query`, `403` `forbidden`, `404` `unknown_group`, `503` `not_configured` stay on screen.

After add/remove, reload rooms on this screen (and the list on focus). Adding a member does not add a direct room to the list. A removed member disappears from the group. The removed session already leaves an open thread on `event: removed`. The rooms list does not live-update. No contact import. The address is the Kernel smart wallet, not the embedded wallet.

**Done.** Admin opens a room and uses Members, then pastes the other session’s Kernel address (Account); that session’s `GET /rooms` lists the group. Remove: that session’s subscribe ends with `event: removed`, and `GET /rooms` no longer lists the group. A room where this wallet is not admin has no Members control. A new install of the same admin wallet still sees Members (`GET /rooms.adminWallet`).

### 5. Grant and revoke

Built. Account lists the connected agent. **Add** opens `app/src/app/agent.tsx`. Native header off; the bottom bar is hidden on `/agent`. In-screen **Account** back. The phone does not generate the agent key.

On focus, `GET /members/me/agent`. `200` `null` is the paste form: uncompressed P-256 key (`0x04` plus 128 hex, sent lowercase) and a public https URL. Each field has the rule on screen and a reason when the paste is wrong. **Connect** is `POST /members/me/agent`. The 200 body stays on screen as a pending grant: quorum id, full key, fingerprint, URL, and that the key can read and post as the member, and it can ask the gateway to submit the strict send, with no policy. **Grant** calls `addSigners` from `useSigners` on the **embedded** wallet, `{ address, signers: [{ signerId: quorumId, policyIds: [] }] }`. Then `GET` again. Do not `GET` between POST and Grant: an unlisted quorum makes `GET` delete `dr_endpoints`. Leaving before Grant and coming back shows paste again. After Grant, the phone returns to Account.

`200` with `{ quorumId, agentPublicKey, endpointUrl }` is connected. Account lists it (fingerprint and endpoint) with **Revoke**: `removeSigners({ address })` on the embedded wallet, then `POST /signers/revoke` with `{ "signer": agentPublicKey }`. Not `DELETE /members/me/agent`. `409` `still_listed` stays on screen. `400` `invalid_query`, `409` `conflict`, `503` `not_configured` / `unavailable` stay on screen. See [delegation](../docs/delegation.md#how-a-dealroom-agent-gets-access).

**Done.** After the grant, `GET /members/me/agent` is the object. After revoke it is `null`. A later call with that agent key is 401.

### 6. Review

Built. Score is action-only. There is no exec-summary UI yet, so the phone does not POST `summaryId`. See [supervision](../docs/supervision.md#feedback).

On a thread (`app/src/app/room/[groupId]/[room].tsx`), a thumbs up and **More** appear only on a verified envelope this member's agent signed with this member's wallet. The phone loads that key from `GET /members/me/agent`. The owner's own posts, another member's posts, another member's agent, unverified rows, and the gateway speaker have no score control. Thumbs up is a quick `+1` with no words. **More** expands `app/src/components/score-form.tsx`: optional words (at most 2000, same as `TEXT_MAX`) and **-1 / 0 / 1**. `POST /scores` sends `{ score, signer, room, signerSeq, words? }` with that envelope's `signer` / `signerSeq` and this thread's `room`. A second tap on the same target is another POST (another row). The thread status line shows `200` or `${status} ${code}`. The form collapses after a 200.

Helpers live in `app/src/scores.ts`: `WORDS_MAX`, the POST body, `{ ok: true, id }`, and `GET /scores/summary`. The phone sends the words only on `POST /scores`. It does not call the agent URL itself. How those words are delivered is [open question 4](../docs/open-questions.md#4-how-feedback-words-reach-the-agent). The summary form waits for an exec-summary UI.

Scores are per agent. Account's agent row shows that signer's line from `bySigner` (`average` and `total`, or "No scores yet"). **Detail** opens `app/src/app/agents/[signer].tsx`. Native header off; the bottom bar stays hidden because the path starts with `/agent`. In-screen **Account** back. On focus, `GET /members/me/agent` and `GET /scores/summary`. The page shows the endpoint, the full key, and that signer's `total`, `average`, and `byValue`. It does not show other signers or the global `byDay` rollup. A signer that is not the connected agent is refused on screen. A bad body is an error, not a fake empty summary. The read is still global while one group is the demonstration ([open question 3](../docs/open-questions.md#3-who-can-read-the-score-aggregates)); the phone filters to this agent. Refresh on focus. The score does not change the log or the grant.

**Done.** An action tap moves the counts on `GET /scores/summary` (`bySigner` for that envelope's signer). Scoring the same target again adds a count; it does not replace the earlier row.

### 7. Settle

From a room, the owner can settle a ticket the fold says is Accepted, when this wallet is a party. `POST .../strict-send` with the ticket hash quotes the transfer. The screen shows the counterparty and the stake in USDC base units, and it checks that `authorizationPayload` is Privy's `secp256k1_sign` of the quoted user-operation hash before `generateAuthorizationSignature`. Confirm posts that signature to `.../strict-send/:intentId/confirm`.

`submitted` means the bundler accepted the operation. The phone treats the transfer as done when a `send-receipt` row arrives, signed by the gateway speaker. A `Disputed` ticket has no pay action ([open question 2](../docs/open-questions.md#2-how-a-disputed-ticket-resolves)). The phone does not build a general ticket composer in this chunk. Posting an offer is an ordinary signed envelope; this chunk is the quote and the confirm.

The funded round trip is [V-2](#live-checks) and [V-6](#live-checks). Those need the Privy app from [V-1](#live-checks), a bundler key, and a balance. The screen is done when the gateway returns a quote and confirm accepts a signature, or returns the documented refusal. V-2 does not block chunk 8.

**When it's done.** On an Accepted ticket, the owner sees the counterparty and the stake, signs the quoted bytes, and confirm returns. A Disputed ticket offers no settle action.

### 8. Voting

One Semaphore identity per group, generated at random and kept in SecureStore. It is not derived from the wallet or the passkey. That is the current half of [open question 5](../docs/open-questions.md#5-where-the-voting-identity-comes-from). A lost identity is rotated by the admin; the phone cannot reconstruct it.

The member's phone shows the commitment. The admin's phone, for a group it created, registers that commitment with `POST .../tree/members` for the member's Kernel address. The member reads `GET .../tree` and checks that their commitment is listed and that `memberCount` matches the group.

The admin opens the poll with a question and a deadline in the future (`POST .../polls`). Chunk 3 already renders `poll-open` in `main`. This chunk adds the vote.

Install `SemaphoreReactNative` with `npx expo install` from a path the module supports, then compile again with `npm run dev`. The proof is made on the phone. The message is `<vote>:<revision>` (`yes:1`, `no:2`, `abstain:3` on the first ballot) packed as left-aligned ASCII into the field the gateway checks. The scope is the poll id, packed the same way. The root is the poll's frozen root. `POST .../ballots` uses the owner session. The phone then finds the returned nullifier and hash in `poll:<pollId>`. A change of vote is a new proof with a strictly higher revision.

The tally is `GET .../polls/:pollId`. The admin closes at or after the deadline (`POST .../close`). Who else may close is [open question 6](../docs/open-questions.md#6-who-closes-a-poll-at-its-deadline); this chunk follows the API, which is admin only. The phone does not file an abstain on its own when the member has not voted.

**When it's done.** A proof made on the phone is accepted at ingest ([V-8](#live-checks)). The voter finds that nullifier in the poll room. The tally on the poll screen matches `GET .../polls/:pollId`.

## Not in these chunks

- **Private channels.** When that work starts, the kind names are `private-invite` and `private-accept`. See [communication](../docs/communication.md#optional-private-channels) and [open question 11](../docs/open-questions.md#11-private-channel-key-exchange).
- **Phone push.** The live path is the open subscribe stream. See [open question 10](../docs/open-questions.md#10-phone-push).
- **Richer polls.** More than one binary question, after this loop works. See [voting](../docs/voting.md#the-first-poll-one-binary-question).
- **Passkey login.** Email is the only method in these chunks. `loginWithPasskey`, Associated Domains, and a real-device passkey check are [V-4](#live-checks), and they wait until passkey login is added.
- **Passkey PRF** as the voting identity. SecureStore is the identity these chunks use.
- **Android, EAS, and a store listing.** The simulator is the check for chunks 1–8.

## Live checks

None of these have been run. They are checks. The phone chunks above do not replace the ones that have no phone work.

- **V-1.** A new Privy app provisions Kernel `0.3.1` with ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`. The wrap assumes that. If a new app provisions something else, stop and re-decide. No phone chunk. This blocks a funded [settle](#7-settle).
- **V-2.** One strict-send round trip: the caller signs the Privy `secp256k1_sign` bytes, the gateway forwards that signature, and Privy returns a signature of the user-op hash. The owner path is [settle](#7-settle). Chat envelopes are not part of this check. They use the speaker's P-256 `sig`.
- **V-4.** Apple and Google Associated Domains for passkeys on the DealRoom domain, then `loginWithPasskey` on a development build and a real device. Passkey login is not part of [session](#1-session). This check runs only if that login is added.
- **V-5.** The server-side Privy read of a wallet's signer list, including immediately after a removal. No phone chunk. [Grant and revoke](#5-grant-and-revoke) assume it.
- **V-6.** The gateway's bundler and paymaster on Base, through inclusion of one strict-send user operation. The funded run of [settle](#7-settle).
- **V-7.** `LISTEN` / `NOTIFY` on one dedicated connection, and a revoke or member removal closing streams on a second process. No phone chunk. The process is still one Node process.
- **V-8.** A proof made on a phone (`SemaphoreReactNative`) verifies at ballot ingest, including the left-aligned ASCII packing of `<vote>:<revision>` and the poll id. That is [voting](#8-voting). The gateway tests use proofs made with the JavaScript libraries.

## Gateway edges these chunks leave alone

- A `Disputed` ticket cannot be paid through the checker, and the gateway does not resolve a dispute. How a dispute resolves is [open question 2](../docs/open-questions.md#2-how-a-disputed-ticket-resolves).
- `dr`, `dr_revoke`, and `dr_member` are the seam for a second process. A second process has not been run (V-7).
- The code assumes the Kernel validator in V-1. It does not read the validator on the deployed wallet.
