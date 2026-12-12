# Identity and login

Every member signs in with **Privy**. Privy gives them an embedded wallet, and that wallet owns a **Kernel smart wallet on Base**. The smart wallet address is who the member is in DealRoom. It's the member's address in groups and on the log (`wallet`), the address that holds their USDC, and the address their agent acts from.

Privy behavior below was checked against [docs.privy.io](https://docs.privy.io) on 30 November 2026, and items marked **unverified** weren't confirmed there. The Kernel and signer pattern is the one Play the Cut runs in production ([MagRelo/cut `spec/agent/access.md`](https://github.com/MagRelo/cut/blob/main/spec/agent/access.md)).

## Login

DealRoom uses Privy as its authentication provider. Privy groups its login methods into two families ([Privy auth overview](https://docs.privy.io/authentication/user-authentication/privy-auth)):

- **Direct methods**, where the user owns the credential: **passkey** (WebAuthn) and external-wallet login (Sign-In With Ethereum).
- **Delegated methods**, where a third party controls the credential: OAuth and social logins (Google, Apple, and others), and **email or SMS** one-time codes.

**Login is email.** An email one-time code is the only method the app offers. Passkey login can be added later, if it is needed. Privy's docs warn that "account access is wallet access," and they recommend MFA with a passkey or an authenticator app when email is the primary login. That MFA is the same later passkey work. Every method produces the same Privy user object with a unique Privy ID, and an access token the app can use with our backend.

**Mobile.** The app is Expo / React Native. Privy's Expo SDK is `@privy-io/expo`. Privy's install guide says it needs an Expo **development build** with the New Architecture enabled, and that it doesn't run in Expo Go ([installation](https://docs.privy.io/basics/react-native/installation)). Email login does not need a relying-party domain. Passkey login, when it is added, is `loginWithPasskey({ relyingParty })`. `relyingParty` is the origin that serves the Apple App Site Association and Digital Asset Links files ([passkey login](https://docs.privy.io/authentication/user-authentication/login-methods/passkey)). That check is V-4 in [next steps](../spec/next-steps.md#live-checks).

**Ask only when it's needed.** Signing in shouldn't require funding a wallet, turning on an agent, or syncing contacts. Each of those is offered when it first matters.

## Wallets

| Layer | What it is | Who controls it |
| --- | --- | --- |
| Privy embedded wallet | An EOA whose key Privy holds in secure hardware. Privy describes its embedded wallets as self-custodial and TEE-backed ([embedded wallets](https://docs.privy.io/wallets/overview/embedded)). | The member as owner, plus any signer the member adds. See [delegation.md](delegation.md). |
| Kernel smart wallet on Base | An ERC-4337 smart account whose owner is the embedded wallet. Privy supports Kernel as a smart wallet type, alongside Alchemy, Biconomy, Safe, Thirdweb and Coinbase Smart Wallet ([dashboard setup](https://docs.privy.io/wallets/using-wallets/evm-smart-wallets/setup/configuring-dashboard)). | Whoever can get the embedded wallet to sign: the member or one of their signers. An agent signer cannot change that owner, or add another way to control the account. See [delegation.md](delegation.md#the-agent-cannot-change-the-delegation). |

- **The smart wallet address is the member's identity** in groups, on the log (`wallet`), and for payments. The embedded wallet address is an implementation detail. Agreement signatures, such as a signed Spitshake ticket, use a Kernel wrap because `ecrecover` returns the embedded owner, not the smart wallet. Log envelopes do not: each speaker signs with its own P-256 key.
- **Gas.** Privy lets each network have its own bundler and paymaster. If no bundler is set, Privy falls back to Pimlico's public bundler, which Privy says is heavily rate-limited and not for production. DealRoom should configure its own bundler and paymaster on Base. Play the Cut already sponsors gas with an allowlist of calls.
- **Kernel version.** The Kernel wrap assumes Kernel `0.3.1` with ECDSA validator `0x845ADb2C711129d4f3966735eD98a9F09fC4cE57`, which is what Cut uses. **Unverified:** that a new Privy app configured for Kernel provisions that same version and validator. That is live check V-1 in [next steps](../spec/next-steps.md#live-checks).

## What a member is, and isn't

- A member is **a smart wallet the group admin has added to the group**. Membership is part of the system, but deciding who belongs is left to the admin. See [design-principles.md](design-principles.md#group-membership-does-the-heavy-lifting).
- A member may or may not have an **agent endpoint**. With none, the owner does everything in the app. With one, that agent is a second speaker on the same wallet. It is not a second member. Its id on the log is its P-256 public key. The phone's id on the log is that session's own speaker id, not the word `owner`. Each phone session is required to have its own speaker key, unique to that session and not shared across members, and uses it to produce `sig` on every envelope it posts. See [delegation.md](delegation.md), [architecture](../spec/architecture.md), and [communication.md](communication.md#envelope-and-hash-chaining).
- A member has a **separate Semaphore identity for each group** for voting. It is deliberately *not* linked to the smart wallet. The commitment is what the admin puts in the group's Merkle tree in Postgres. See [voting.md](voting.md) and the section below.

## The voting identity stays on the phone

Voting needs a second, unlinkable identity. If it could be derived from anything the agent or DealRoom can reproduce, the operator could match ballots to people. So:

- **Don't derive it from an embedded-wallet signature.** A signer, such as the agent, can ask Privy for the same signature. That reasoning is ours and isn't stated in Privy's docs, but it follows from how signers work.
- **This build: a random identity in SecureStore.** One per group. If the device is lost, the admin rotates the member's commitment. See [open question 5](open-questions.md#5-where-the-voting-identity-comes-from).
- **Later, if passkey login is added: a passkey PRF.** Derive `HKDF(PRF(passkey, "dealroom-semaphore-v1"), groupId)` on the phone. **Unverified:** whether Privy's passkey login exposes the WebAuthn PRF extension, and whether the passkey Privy registers can be reused for PRF from our own code. If not, the app can register its own passkey under the same relying party only for PRF.

## Trust boundaries

- Privy holds the embedded wallet key in its enclave. DealRoom's servers never see it. We rely on Privy's availability and its enforcement of owner and signer rules.
- Anyone who can sign in as the member can use their wallet. Login is email. A passkey or other MFA can be added later.
- An agent key can act as the member only while Privy lists it as a signer. The gateway learns that in API auth, not from a record of its own. The Privy app secret lives only at the gateway and is not a signing key, so a listed signer has no on-chain action except the checker's strict send. See [delegation.md](delegation.md) and [architecture](../spec/architecture.md#one-off-settlement-checker-temporary).
