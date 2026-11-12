# Onboarding

Principle: **defer every ask until it is needed.** Do not make the new user fund a wallet, turn on an agent, or sync contacts before they have a reason. The happy path is a friend's referral link → a passkey → a chat already open with that friend and a first proposal waiting.

## The six steps

1. **Open the app from a friend's LightForest referral link.** A deep link records the referral (for the ReferralTree path) and shows who invited them. If the app is not installed, the link should land in the store and then continue the same flow. **Unverified:** exact deep-link and deferred-link behavior on iOS and Android until we pick a provider.
2. **Create a passkey.** One tap creates the smart wallet and registers an XMTP inbox on our self-hosted backend, with this phone as the first installation. The inviter's inbox is auto-allowlisted in XMTP consent, so the two can already message each other. No seed phrase.
3. **Turn on the agent (optional, but offered clearly).** A second passkey tap authorizes the server agent as a second installation of the same inbox **and**, unless the user picks "ask me every time," grants the agent a small spending permission. Defaults: about **$20 per action** and **$50 per week**, approved LightForest contracts only, with an expiry. Details and wallet constraints are in [permissions.md](permissions.md). The user can skip the agent entirely and remain inbox-only.
4. **Quick preferences.** A short screen: interests (play, referrals, or both; maybe a couple of tags), how often to ping (quiet / normal / only when something needs me), and an optional contact sync to find friends already on LightForest. All of this can be skipped or done later.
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
  participant XMTP as XMTP backend
  participant Agent as Node agent
  participant Onramp as Coinbase Onramp
  participant Base as Base contracts

  Friend->>User: LightForest referral link
  User->>App: open link
  App->>App: record referral, show inviter
  User->>PK: one tap — create passkey
  PK->>App: smart wallet ready
  App->>XMTP: register inbox, phone installation
  App->>XMTP: allowlist inviter consent
  App->>User: offer to turn on agent
  alt user turns agent on
    User->>PK: second tap — authorize agent
    PK->>XMTP: add agent installation
    PK->>Base: grant scoped session / spend permission
    App->>Agent: start always-on agent
  else user stays agentless
    App->>App: inbox only
  end
  App->>User: optional preferences, optional contacts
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
| Create passkey | Biometric / platform passkey; XMTP inbox registration |
| Turn on agent | Installation + spending grant, or "ask me every time" (installation only, no spend) |
| Preferences | Optional, skippable |
| Contact sync | Optional, later |
| Notifications | When the agent is on, or when the user wants proposal alerts; can wait until the first push |
| Funding | When a proposal or in-scope action actually needs a balance |
| Out-of-scope signature | At the moment of that action, via passkey |

Revoking the agent, tightening the grant, or switching to "ask me every time" is always available in the app. See [permissions.md](permissions.md).
