# Transport

LightForest Agents is **XMTP native**. Human chats, the agent's messages to its own user, a small group status, suggestions, approval requests, and digests all travel on [XMTP](https://xmtp.org/). We lean on that existing messaging standard — groups, installations, content types, push, and [MLS](https://www.rfc-editor.org/rfc/rfc9420.html) encryption (RFC 9420) — rather than inventing a chat channel of our own. An internal WebSocket channel was considered and rejected for that reason. There is no heavy agent-to-agent negotiation in v1; see [agent-protocol.md](agent-protocol.md).

This is a design proposal, not an implementation. Research date: **14 November 2026**. Facts below were checked against official XMTP docs and blog posts on that date and are linked. Anything not confirmed is marked **unverified**.

The social point is simple: friends already message each other, and the agent only joins that inbox if the user explicitly says so. A yes from the passkey is what lets the agent read the thread; taking that authorization back is what stops it.

## Network status

The hosted XMTP network (`dev` and `production`) **shuts down on 1 February 2027**. That date is from the official announcement [Self Hosted XMTP](https://blog.xmtp.org/self-hosted-xmtp/) (Nick Molnar, 21 October 2026). Shane Vitarana's companion post, [the next evolution of XMTP](https://blog.xmtp.org/future-of-xmtp/) (21 October 2026), says the same thing more generally ("early 2027").

The path forward is **not** another shared network that XMTP Labs operates. XMTP is now an open-source messaging stack you run yourself, or that you point at a backend someone else hosts. Official migration guidance: [Migrate to a self-hosted backend](https://xmtp.org/get-started/migrate-to-self-hosted/). Clients pass a `backendUrl` instead of `env: 'production'`. All participants in a conversation must use the **same deployment**. There is no live message migration from the hosted network. There is no XMTP token.

LightForest Agents should therefore operate (or clearly choose) its own XMTP 8.x backend from day one, and should not build the inbox on the legacy hosted network. Official run and deploy docs: [Run the backend](https://xmtp.org/get-started/run-the-backend/), [Deployment overview](https://xmtp.org/deploy/overview/). The published image to pin, as of this research date, is `ghcr.io/xmtp/backend:8.0.0-rc4`.

As of 14 November 2026, official install docs still say to pin SDK and backend **8.0.0-rc4** ([Install the XMTP SDK](https://xmtp.org/get-started/install/)). A stable 8.0.0 with forwards-compatibility was discussed around early November 2026; whether a stable pin has superseded rc4 in the official docs is **unverified** here, so this spec stays on the documented rc4 pin until that is rechecked.

## Identity, installations, and the agent

XMTP identity can be an Ethereum account or a **passkey**. Official: [Identity model](https://xmtp.org/protocol/identity/), [Inboxes](https://xmtp.org/sdk/inboxes/), [Use signatures](https://xmtp.org/sdk/use-signatures/). Creating an inbox, or adding an installation, needs a signature from that identity. The recovery identity's signer can revoke installations.

The model in this spec:

1. The user's **passkey wallet** registers an XMTP inbox on the LightForest backend. The phone is the first installation.
2. If the user turns the agent on, a further passkey signature authorizes a **server installation** of the *same* inbox. The server holds that installation's keys and encrypted local database. It never holds the passkey.
3. From then on the agent can read messages sent to that inbox and to the groups the inbox belongs to — the same way a second device would. That access is **explicit**, **per user**, and **revocable**. That is the privacy story. It is not the server reading everyone's mail by default.
4. Revoking the installation (the recovery / passkey signer, in-app) removes its authorization. It stops receiving new messages. Official docs note that revocation does not delete a local copy of earlier messages already on that installation.
5. The backend default is **10 active installations per inbox** (`mls.max_installations_per_inbox`, configurable from 1 to 100). Official: [Rate limits and capacity](https://xmtp.org/reference/limits/). Losing the phone's or the agent's local database creates a **new** installation and uses a slot, so both databases must be persisted. Official Agent docs say the same: persist the local database across restarts; losing it creates a new installation ([Build an agent](https://xmtp.org/agents/quickstart/)).

End-to-end wiring of *our* passkey smart wallet, as an XMTP `passkey` (or SCW) signer, plus adding a server installation from the Expo app, is **unverified** until we build it. Compatibility notes stay in [compatibility.md](compatibility.md).

## History

Official sync docs are specific: [device sync](https://xmtp.org/sdk/sync/) shares **consent records and HMAC root keys** between a user's installations. **It does not transfer message history.** To move history, use an **archive**. Official: [Archive format](https://xmtp.org/specs/arch-archive-format/), [XIP-71: Archive-based backups](https://improve.xmtp.org/t/xip-71-archive-based-backups/1117). Under MLS, an imported conversation starts inactive and read-only until an existing member adds the new installation; that addition can happen automatically as other members come online.

So the agent, once authorized, sees **new** messages on the inbox and its groups. It does not automatically see chats from before it was added, unless the app imports an archive and the installation is welcomed into those conversations. Whether we import history to the first-party agent at all is a product choice and is **unverified**. For quietly negotiating a new night with friends, forward-looking access is usually enough.

## Envelopes and content types

We still think in terms of a small set of envelope kinds, but they are carried as **XMTP content types**, not as a private wire format. Official standard types, and how to register custom ones (with a human-readable `fallback` string), are in [Understand content types](https://xmtp.org/content-types/overview/). A content type ID has the form `authorityId/typeId:versionMajor.versionMinor`.

Prefer a standard type wherever it already fits:

| Envelope | XMTP content type | Notes |
| --- | --- | --- |
| `chat` | `xmtp.org/text:1.0` (or `xmtp.org/markdown:1.0`) | Ordinary message in a thread. Threaded replies use `xmtp.org/reply:1.0`. Reactions use `xmtp.org/reaction:2.0`. |
| `ack` (`delivered` / `read`) | `xmtp.org/readReceipt:1.0` | Official read-receipt type. A `rejected` ack, or an ack of a card rather than a chat line, is a LightForest custom type — exact shape **unverified**. |
| `opportunity_suggestion` | custom, e.g. `lightforest.app/opportunitySuggestion:1.0` | A cycle nudge or reminder from the agent to its own user (deadline, unpaid, lineup unset). Fallback: the same thing in plain text. |
| `pick_suggestion` | custom, e.g. `lightforest.app/pickSuggestion:1.0` | A suggested lineup or other cycle choice. Fallback: a short list. |
| `member_status` | custom, e.g. `lightforest.app/memberStatus:1.0` | The tiny [group surface](agent-protocol.md#a-tiny-group-surface): this member is in or out, paid or not, lineup set or not. Fallback: "Alex is in, lineup set." |
| `feedback_request` | custom, e.g. `lightforest.app/feedbackRequest:1.0` | The agent needs a preference or a yes/no that is not a chain signature (for example, re-confirm this cycle). Fallback: the question, in plain text. |
| `approval_request` | custom, e.g. `lightforest.app/approvalRequest:1.0` | A rare case that still needs a passkey signature (for example revoking or widening the grant). Fallback: what needs signing. Official `xmtp.org/walletSendCalls:1.0` may fit some signature requests; whether we use it or a custom type is **unverified**. |
| `digest` | custom, e.g. `lightforest.app/digest:1.0` | Payments, joins, or confirmations that already happened, as a batch or a digest line, not a push. Fallback: a one-line summary. |

The `lightforest.app` authority and the exact type IDs are a starting proposal, **unverified** until we register them. Custom codecs are passed to `Client.create` / `Agent.create` as official docs describe. A transport (or the XMTP SDK wrapper) must be able to carry every kind; it must not drop a group status or a pick suggestion just because one client renders only plain text.

`ack` statuses (starting set): `delivered`, `read`, `rejected`. Whether we also ack executions under the grant, or only human-visible cards, is an open question.

## Groups

Friend chats and group nights map onto ordinary XMTP conversations. Official: [Conversations and group chats](https://xmtp.org/sdk/conversations/), [Groups](https://xmtp.org/sdk/groups/).

- A one-to-one thread with a friend is an XMTP **DM**.
- A circle of friends, a [quorum / subscription pool](frost-subscription-pool.md), or any night that needs a shared thread is an XMTP **group**, created with `conversations.createGroup`. Set the name, description, and optional app data at creation (for example the pool id and opportunity `kind`).
- The backend default is **250 members per group**, counting **inboxes, not installations**. Official: [Rate limits and capacity](https://xmtp.org/reference/limits/). The running example of 25 friends fits easily. A member's phone and their authorized agent are the same inbox, so both already belong to the group.
- Group permissions and roles are part of the standard. How much we use them (who may invite, who may post a booking announcement) is a product choice and is **unverified**.

The agent talks to its own user in a DM (or a thread the UI presents as "your agent"). Group status lives in the friends' existing XMTP group. Whether those two ever share one thread is a minor product choice, not a v1 blocker.

## Push

Official v8 push is **built into the backend and the SDKs**. The backend sends notifications through **APNs, FCM, or an HTTPS webhook**. The Android, iOS, Node, and React Native SDKs register a recipient with `enableNotifications`. Official: [Push notifications](https://xmtp.org/sdk/push-notifications/), and the announcement that operators who ran a separate push server should switch to the built-in path and retire it ([Self Hosted XMTP](https://blog.xmtp.org/self-hosted-xmtp/)).

A push is a **sync hint**. The payload contains a topic and a sequence id, not the encrypted message, and not plaintext for a notification preview. The app opens the existing installation, syncs, decrypts, and then decides what to show — including the interrupt policy in [opportunity-discovery.md](opportunity-discovery.md#interrupt-policy-push-vs-digest-vs-silence). Deadline nudges, feedback requests, and similar cycle reminders are the kinds of events that should interrupt; silent or digest items should not automatically become alerts.

The local development backend does not configure APNs. A signed device build, and a production backend with the APNs and FCM channels configured, are required for real delivery. That operational work — Apple and Google credentials, and a dignified preview that does not leak the message body — is an [open question](open-questions.md#still-open-xmtp-backend-transition-and-push).

## Multi-device and bring-your-own-agent

Additional phones are additional installations of the same inbox, under the same cap of 10. Consent stays in sync across them when [device sync](https://xmtp.org/sdk/sync/) is on (the default). Message history across devices uses an archive, as above.

The protocol stays **open** for a later bring-your-own agent. A third-party agent should speak the same content types and present an [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) identity. On today's self-hosted XMTP, that agent has to join **the same LightForest backend**. Official migration guidance is explicit: all participants in a conversation must use the same deployment. Whether two self-hosted backends will later interconnect, so a BYO agent on another operator's network can reach a LightForest inbox, is **unverified** and is not something we should assume for v1.

## SDKs

As of 14 November 2026, official docs recommend these pins ([Install the XMTP SDK](https://xmtp.org/get-started/install/)):

| Piece | Package | Notes |
| --- | --- | --- |
| Phone | `@xmtp/react-native-sdk@8.0.0-rc4` | Official [React Native and Expo](https://xmtp.org/get-started/react-native/) guide: use an **Expo development build** or a prebuilt native project. **Expo Go cannot load this package.** Hermes and the New Architecture are required. Expo development builds on iOS have a floor of **iOS 16.4**. Rebuild the native client when the native dependency changes; an over-the-air JavaScript update cannot add it. |
| Agent | `@xmtp/agent-sdk@8.0.0-rc4` | Official [Build an agent](https://xmtp.org/agents/quickstart/) guide. Node.js 22.12.0 or later. The Agent SDK re-exports the Node SDK. |
| Node | `@xmtp/node-sdk@8.0.0-rc4` | Same pin. |
| Backend | `ghcr.io/xmtp/backend:8.0.0-rc4` | [Run the backend](https://xmtp.org/get-started/run-the-backend/). |

## Trust

- The XMTP backend operator cannot read message plaintext. Encryption is [MLS](https://www.rfc-editor.org/rfc/rfc9420.html). That is a protocol-level guarantee for conversations the operator does not hold an installation key in.
- The **agent host** can read what the authorized installation receives, because the user granted that installation with their passkey. Turning the agent off and revoking the installation ends new access. This is the same class of risk as adding any second device, and it is meant to be visible and reversible.
- The operator still sees some metadata (who messaged whom, when, size). **Unverified:** how much of that we retain.
- A compromised agent can still message consented friends and, if a grant is active, spend up to the remaining cap. Messaging compromise is revoked by revoking the XMTP installation. Spend is revoked on-chain. See [permissions.md](permissions.md).

## What does not move into the transport

The passkey, the ERC-7715 session account, and LightForest / Base settlement are not transport concerns. The agent still never holds the passkey. Actions the grant covers are signed by the session account. Feedback still surfaces as a `feedback_request` content type, delivered according to the interrupt policy.

## Sources

- [Self Hosted XMTP](https://blog.xmtp.org/self-hosted-xmtp/), Nick Molnar, 21 October 2026. Hosted `dev` / `production` shut down 1 February 2027. SDK 8 targets self-hosted backends. Built-in push; no token.
- [Introducing the next evolution of XMTP](https://blog.xmtp.org/future-of-xmtp/), Shane Vitarana, 21 October 2026.
- [Migrate to a self-hosted backend](https://xmtp.org/get-started/migrate-to-self-hosted/), [Run the backend](https://xmtp.org/get-started/run-the-backend/), [Deployment overview](https://xmtp.org/deploy/overview/), [Install the XMTP SDK](https://xmtp.org/get-started/install/). Research date 14 November 2026; recommended pin 8.0.0-rc4.
- [React Native and Expo](https://xmtp.org/get-started/react-native/), [Build an agent](https://xmtp.org/agents/quickstart/).
- [Identity model](https://xmtp.org/protocol/identity/), [Inboxes](https://xmtp.org/sdk/inboxes/), [Use signatures](https://xmtp.org/sdk/use-signatures/), [Rate limits and capacity](https://xmtp.org/reference/limits/).
- [Understand content types](https://xmtp.org/content-types/overview/), [Conversations and group chats](https://xmtp.org/sdk/conversations/), [Groups](https://xmtp.org/sdk/groups/).
- [Push notifications](https://xmtp.org/sdk/push-notifications/), [Sync](https://xmtp.org/sdk/sync/), [Archive format](https://xmtp.org/specs/arch-archive-format/), [XIP-71](https://improve.xmtp.org/t/xip-71-archive-based-backups/1117).
- [RFC 9420: Messaging Layer Security](https://www.rfc-editor.org/rfc/rfc9420.html). [ERC-8004](https://eips.ethereum.org/EIPS/eip-8004) for later BYO agent identity.
