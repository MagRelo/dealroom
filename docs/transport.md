# Transport

v1 messages travel on an **internal channel**. XMTP is an optional **external transport plug-in** behind the same interface. Agent logic, the chat UI, and the [agent-to-agent schema](agent-protocol.md) should not depend on which transport is active.

This is a design proposal, not an implementation. The envelope and interface below are starting shapes. Exact cryptography, wire codecs, and delivery semantics are **unverified** until we build them.

## Why the default is internal

Until we need something XMTP uniquely provides, all communication is internal: our app, our first-party agent, and our server.

1. **Less infrastructure.** A default XMTP inbox would mean operating a self-hosted XMTP 8.x network from day one, plus wallet-bound inbox registration, installation keys, and database persistence for every user. An internal channel is our backend, WebSockets for live chat, and ordinary push notifications.
2. **No wallet-bound identity requirement.** Chat and agent messages use an app user id and per-device keys. The passkey smart wallet remains the on-chain identity root (grants, out-of-scope signatures). It is not required to open a thread or receive a proposal.
3. **Hosted XMTP shuts down on 1 February 2027.** The [self-hosted XMTP announcement](https://blog.xmtp.org/self-hosted-xmtp/) (Nick Molnar, 21 October 2026) says hosted `dev` and `production` go away on that date, and SDK 8.x targets self-hosted backends only. We should not build the default inbox on a network that will be gone. Self-hosting is needed **only if we enable the XMTP plug-in**. Compatibility findings for that plug-in are in [compatibility.md](compatibility.md).

## When to turn the plug-in on

Enable XMTP later, still behind the `Transport` interface, when at least one of these becomes real:

- **Bring-your-own agent.** An outside agent or another app needs to message the user through an open protocol rather than our API.
- **Cross-app messaging and portability.** Users should keep their inbox and contacts if they leave our app, or talk to people who are not on our backend.
- **Provable no-server-read encryption.** XMTP's MLS is a protocol-level guarantee that the relay operator cannot read plaintext (for conversations the operator does not hold an installation key in). Our internal E2E is a product promise; it is not that kind of independently checkable guarantee. See [Trust](#trust).

Until then, keep the message format clean so the plug-in can be added without changing agent logic.

## Envelope

Every message, human-facing or agent-to-agent, is a versioned envelope. Transports send and receive envelopes. They should not parse the payload except as needed for routing, size limits, or (on XMTP) content-type wrapping.

```text
protocol: lightforest-agents
version: 1
id:            // this message id
thread:        // conversation or negotiation id
from:          // sender identity (see below)
to:            // one or more recipient identities
type:          // see types
created_at:
expires_at:    // optional
ack_of:        // optional; set on type ack
payload:       // type-specific body
```

**Identity** on the internal channel is an app `user_id` plus a `device_id`. The passkey wallet address may be attached as on-chain identity; it is not the routing key. When the XMTP plug-in is on, the same person also has an `xmtp_inbox_id` (and installations). Mapping our user ids to XMTP inbox ids at plug-in enablement is **unverified**.

### Types

| Type | Who it's for | Meaning |
| --- | --- | --- |
| `chat` | Human | Ordinary message in a thread |
| `opportunity_suggestion` | Human | A complete, ready proposal card (play, referral, or assurance). Same content a `ready` negotiation should already be able to render. |
| `feedback_request` | Human | The agent needs a preference or a yes/no that is not a chain signature |
| `approval_request` | Human | Out-of-scope (or "ask me every time") action; the phone should collect a passkey signature |
| `digest` | Human | In-scope executions and other low-urgency items, delivered as a batch or a digest line, not a push |
| `ack` | Either | Delivery, read, or reject acknowledgement for an earlier `id` |
| `probe` / `interest` / `propose` / `counter` / `accept` / `decline` / `ready` / `withdraw` / `committed` / `settled` / `expired` / `refunded` | Agent (humans do not need to see these, except that `ready` can be shown as an `opportunity_suggestion`) | The [agent-to-agent protocol](agent-protocol.md) kinds, carried as envelope types so one schema rides every transport |

A transport must be able to carry every type. It must not drop agent negotiation messages just because they are not rendered in the chat UI, and it must not require a custom XMTP content type in v1 (that choice only arises if the plug-in is on; it remains **unverified**).

`ack` statuses (starting set): `delivered`, `read`, `rejected`. Whether we also ack in-scope auto-executes or only human-visible cards is an open question.

## Transport interface

Proposal, not implemented. Agent code and the phone UI talk only to this interface.

```text
identity() -> local Identity

send(envelope) -> message id

receive(handler) -> subscription
  // handler is called with each inbound envelope
  // unsubscribe() ends the subscription

ack(message_id, status) -> ok
  // status: delivered | read | rejected
```

Concrete transports:

| Implementation | Role | Notes |
| --- | --- | --- |
| **Internal channel (default)** | Our backend relays envelopes. The phone and the optional server agent each hold a device key. Live delivery is WebSockets; a push is sent when the phone is not connected and the message should interrupt (see [opportunity-discovery.md](opportunity-discovery.md#interrupt-policy-push-vs-digest-vs-silence)). Ciphertext is stored for sync. | v1 |
| **XMTP plug-in (optional)** | Same envelopes, sent as XMTP messages on a self-hosted 8.x network. The phone is installation 1 of the user's inbox; a turned-on agent is installation 2. Findings and caveats: [compatibility.md](compatibility.md). Enabling this is a later onboarding step, not part of default signup: [onboarding.md](onboarding.md#enabling-the-xmtp-plug-in-later). | Only when BYO, portability, or provable no-server-read is needed |

The first-party agent, consent checks, rate limits, scoring, and session-key grants sit *above* this interface. Switching transports, or running both for a while during a migration, should not change those rules. **Unverified:** whether a user can run both at once, and how history is exported if we later enable XMTP.

## Internal channel

Intended shape, not a built system:

- **Backend.** Authenticated API plus a message store. The store should hold ciphertext and the metadata needed to route, sync, and apply retention. Exact retention and metadata policy are **unverified**.
- **WebSockets.** The phone (and the agent process) keep a connection for live chat and negotiation traffic.
- **Push.** Used for feedback requests, approval / signature requests, agentless proposals, and other interrupt-worthy events. Silent or digest items should not automatically become pushes. **Unverified:** whether notification payloads can stay encrypted; APNs and FCM previews often need a short plaintext title or body.
- **End-to-end encryption with per-device keys.** Each phone and each agent instance has a device key pair. Recipients encrypt to the devices that should read the thread. The backend relays ciphertext. The exact scheme (for example a double ratchet, MLS, or simpler per-conversation sealed boxes), multi-device history, and backup without giving the server plaintext are all **unverified**.

Consent is a product-level friend allowlist on our backend (the inviter is auto-allowlisted from a referral link). It is not XMTP consent. If the XMTP plug-in is later enabled, XMTP consent should be kept in sync with that allowlist; whether device sync does that reliably is already an [open question](open-questions.md).

## Trust

- The internal backend operator always sees metadata (who messaged whom, when, size). **Unverified:** how much of that we retain.
- Per-device E2E is intended to keep **human-to-human** plaintext off the backend. That is a design goal, not a proof. The scheme is unspecified, so treat "the server cannot read DMs" as **unverified** until we pick and review the crypto.
- If the first-party agent is on, the **agent host holds that user's agent device key** and can decrypt any conversation the agent is a party to (negotiations, and any human thread the agent is added to). Turning the agent off and discarding that key should end that access. This is the same class of risk as holding an XMTP installation key.
- A compromised agent can still message consented friends and, if a grant is active, spend up to the remaining cap. Messaging compromise is revoked by disabling the agent device (and, if the plug-in is on, revoking the XMTP installation). Spend is revoked on-chain. See [permissions.md](permissions.md).
- For a guarantee that a relay operator cannot read plaintext even in principle, in conversations they do not hold a device or installation key in, enable the XMTP plug-in and use its MLS encryption.

## What does not move into the transport

The passkey, the scoped session key, and LightForest / Base settlement are not transport concerns. The agent still never holds the passkey. In-scope actions still sign with the session key. Out-of-scope actions and feedback still surface as `approval_request` or `feedback_request` envelopes, delivered as a push on whatever transport is active.
