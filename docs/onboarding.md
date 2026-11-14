# Onboarding

Principle: **defer every ask until it is needed.** Do not make the new user fund a wallet, turn on an agent, or sync contacts before they have a reason. The happy path is a friend's referral link → a passkey → a chat already open with that friend and a first proposal waiting.

Signup **does** register an [XMTP](transport.md) inbox. The passkey is what creates it. If the user turns the agent on, a further authorization adds the agent as a second installation of that same inbox.

## The six steps

1. **Open the app from a friend's LightForest referral link.** A deep link records the referral (for the ReferralTree path) and shows who invited them. If the app is not installed, the link should land in the store and then continue the same flow. **Unverified:** exact deep-link and deferred-link behavior on iOS and Android until we pick a provider.
2. **Create a passkey.** One tap creates the smart wallet and registers an XMTP inbox on the LightForest backend, with this phone as the first installation. The inviter is auto-allowlisted, so the two can already message each other. No seed phrase.
3. **Turn on the agent (optional, but offered clearly).** A second passkey tap authorizes the server agent as a **second installation** of the same inbox **and**, unless the user picks "ask me every time," grants the agent a small spending permission. Defaults: about **$20 per action** and **$50 per week**, approved LightForest contracts only, with an expiry. Details and wallet constraints are in [permissions.md](permissions.md). The user can skip the agent entirely and remain chat-only. The agent then sees new messages on that inbox; it does not automatically receive earlier history unless an archive is imported. See [transport.md](transport.md#history).
4. **Quick preferences.** A short, skippable screen that writes the [user profile](preferences.md): vibe (tone), interests, play vs referral, and how often to suggest (the weekly cap, and optionally quiet hours). Defaults apply if skipped. Per-opportunity overrides are not part of signup; they appear later on a listing card or thread. An optional contact sync can find friends already on LightForest, also skippable.
5. **Funding, deferred.** Do not ask for money during signup. The first time a real opportunity needs a balance (a ready proposal, or an in-scope action the agent cannot fund), offer Coinbase Onramp into USDC on Base. Official Onramp docs describe Guest Checkout with Apple Pay or a debit card on the hosted widget, but that Guest Checkout path is documented as shutting down on 30 June 2026; the current path is the [Headless Onramp API](https://docs.cdp.coinbase.com/onramp/onramp-overview), which embeds Apple Pay or Google Pay in iOS, Android, or web (card methods, US-only, documented weekly card cap). **Unverified:** the exact Headless asset/network list we will offer, and App Store / Play review constraints, until we integrate it.
6. **Land in the inbox.** The friend thread is already open. If the friend has an agent, a first proposal from that agent is waiting (a human-visible card, not a hidden negotiation). If the new user turned their own agent on, their agent can start talking in the background immediately; it should not bury the first human-visible proposal.

Returning users who did not come from a link skip step 1 and are not auto-allowlisted to anyone. They can still turn the agent on later, change the grant, or fund the wallet the first time they need to.

## Sequence

```mermaid
sequenceDiagram
  actor Friend
  actor User
  participant App as Phone app
  participant PK as Passkey wallet
  participant XMTP as LightForest XMTP backend
  participant Agent as Node agent
  participant Onramp as Coinbase Onramp
  participant Base as Base contracts

  Friend->>User: LightForest referral link
  User->>App: open link
  App->>App: record referral, show inviter
  User->>PK: one tap — create passkey
  PK->>App: smart wallet ready
  PK->>XMTP: register inbox, phone as installation 1
  App->>XMTP: allowlist inviter
  App->>User: offer to turn on agent
  alt user turns agent on
    User->>PK: second tap — authorize agent
    PK->>XMTP: add agent as installation 2
    PK->>Base: grant scoped session / spend permission
    App->>Agent: start always-on agent
  else user stays agentless
    App->>App: chat only
  end
  App->>User: optional profile (tone, interests, frequency), optional contacts
  App->>User: open chat with friend, first proposal visible
  Note over User,Onramp: funding is not asked yet
  User->>Onramp: later, when a real opportunity needs USDC
  Onramp->>PK: USDC on Base
```

## Progressive permissions

Ask only for what the current step requires:

| Moment | What we ask for |
| --- | --- |
| Open the link | Nothing but the app itself |
| Create passkey | Biometric / platform passkey, which also registers the XMTP inbox |
| Turn on agent | Agent installation + spending grant, or "ask me every time" (installation only, no spend) |
| Preferences | Optional, skippable. Writes the user profile (tone, interests, play vs referral, weekly cap). Per-opportunity controls come later, on a card |
| Contact sync | Optional, later |
| Notifications | When the agent is on, or when the user wants proposal alerts; can wait until the first push |
| Funding | When a proposal or in-scope action actually needs a balance |
| Out-of-scope signature | At the moment of that action, via passkey |


Revoking the agent (which revokes its XMTP installation), tightening the grant, or switching to "ask me every time" is always available in the app. See [permissions.md](permissions.md). The profile screen and per-opportunity controls stay available after signup; learned notes from feedback can be edited or deleted there. See [preferences.md](preferences.md). Compatibility constraints for the inbox (passkey or SCW signer, installation caps, React Native floors) are in [compatibility.md](compatibility.md).
