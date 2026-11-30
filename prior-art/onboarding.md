> **Archived — not the current design.** Kept as prior art. See [prior-art/README.md](README.md) for why it was archived and [the main README](../README.md) for the current design.

# Onboarding

Principle: **defer every ask until it is needed.** Do not make the new user fund a wallet, turn on an agent, or sync contacts before they have a reason. The happy path is a friend's referral link → a passkey → a chat already open with that friend, and if the group has a recurring opportunity, the current cycle is visible.

Signup creates the passkey wallet and a chat inbox. The communication layer that carries that inbox is [TBD](../docs/communication.md). The passkey is what authorizes it. If the user turns the agent on, a further authorization lets the agent message on their behalf.

## The six steps

1. **Open the app from a friend's LightForest referral link.** A deep link records the referral (for the ReferralTree path) and shows who invited them. If the app is not installed, the link should land in the store and then continue the same flow. **Unverified:** exact deep-link and deferred-link behavior on iOS and Android until we pick a provider.
2. **Create a passkey.** One tap creates the smart wallet. The inviter is auto-allowlisted, so the two can already message each other. No seed phrase.
3. **Turn on the agent (optional, but offered clearly).** A second passkey tap authorizes the server agent to message on this user's behalf **and** requests a one-time [ERC-7715](permissions.md) spending permission for a session account the agent holds. This is a smooth grant, with as few restrictions as possible: we trust the agent, and the real limit is the available balance. Details are in [permissions.md](permissions.md). The user can skip the agent entirely and remain chat-only. How much earlier history a newly authorized agent can see is an open question until a communication layer is chosen. See [transport.md](../docs/communication.md) and [open-questions.md](open-questions.md).
4. **Quick preferences.** A short, skippable screen that writes the [user profile](preferences.md): vibe (tone), interests, and how often to suggest (the weekly cap, and optionally quiet hours). Defaults apply if skipped. Per-opportunity overrides — pick style, auto-renew — are not part of signup; they appear later on a subscription card or thread. An optional contact sync can find friends already on LightForest, also skippable.
5. **Funding, deferred.** Do not ask for money during signup. The first time a real opportunity needs a balance (a ready proposal the grant cannot yet fund), offer Coinbase Onramp into USDC on Base. Official Onramp docs describe Guest Checkout with Apple Pay or a debit card on the hosted widget, but that Guest Checkout path is documented as shutting down on 30 June 2026; the current path is the [Headless Onramp API](https://docs.cdp.coinbase.com/onramp/onramp-overview), which embeds Apple Pay or Google Pay in iOS, Android, or web (card methods, US-only, documented weekly card cap). **Unverified:** the exact Headless asset/network list we will offer, and App Store / Play review constraints, until we integrate it.
6. **Land in the inbox.** The friend thread — or the group that invited them — is already open. If the group has a recurring opportunity, they can see it and the current cycle status, not a hidden agent negotiation. If the new user turned their own agent on, it can start tending that cycle in the background; it should not bury the group chat.

Returning users who did not come from a link skip step 1 and are not auto-allowlisted to anyone. They can still turn the agent on later, or fund the wallet the first time they need to.

## Sequence

```mermaid
sequenceDiagram
  actor Friend
  actor User
  participant App as Phone app
  participant PK as Passkey wallet
  participant Chat as Communication layer (TBD)
  participant Agent as Node agent
  participant Onramp as Coinbase Onramp
  participant Base as Base contracts

  Friend->>User: LightForest referral link
  User->>App: open link
  App->>App: record referral, show inviter
  User->>PK: one tap — create passkey
  PK->>App: smart wallet ready
  App->>Chat: chat inbox ready
  App->>Chat: allowlist inviter
  App->>User: offer to turn on agent
  alt user turns agent on
    User->>PK: second tap — authorize agent
    PK->>Chat: authorize agent messaging access
    PK->>Base: ERC-7715 grant to the agent session account
    App->>Agent: start always-on agent
  else user stays agentless
    App->>App: chat only
  end
  App->>User: optional profile (tone, interests, frequency), optional contacts
  App->>User: open chat with friend, current cycle visible if the group has one
  Note over User,Onramp: funding is not asked yet
  User->>Onramp: later, when a real opportunity needs USDC
  Onramp->>PK: USDC on Base
```

## Progressive permissions

Ask only for what the current step requires:

| Moment | What we ask for |
| --- | --- |
| Open the link | Nothing but the app itself |
| Create passkey | Biometric / platform passkey |
| Turn on agent | Agent messaging access, plus a one-time ERC-7715 spending grant |
| Preferences | Optional, skippable. Writes the user profile (tone, interests, weekly cap). Per-opportunity controls (pick style, auto-renew) come later, on a card |
| Contact sync | Optional, later |
| Notifications | When the agent is on, or when the user wants proposal alerts; can wait until the first push |
| Funding | When a proposal actually needs a balance the grant can reach |


Revoking the agent — its messaging access and its ERC-7715 grant — is always available in the app. See [permissions.md](permissions.md). The profile screen and per-opportunity controls stay available after signup; learned notes from feedback can be edited or deleted there. See [preferences.md](preferences.md).
