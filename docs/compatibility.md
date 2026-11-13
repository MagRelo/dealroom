# Compatibility findings

These findings apply to the **optional XMTP transport plug-in**, not to the default v1 transport. v1 uses an [internal channel](transport.md): our backend, WebSockets, push notifications, and end-to-end encryption with per-device keys. XMTP is added later, behind the same Transport interface, when we need bring-your-own-agent, cross-app messaging and portability, or provable no-server-read encryption.

Hosted XMTP `dev` and `production` shut down on **1 February 2027**. A self-hosted XMTP 8.x backend is required **only if we enable this plug-in**. Do not build the default inbox on the hosted network, and do not stand up self-hosted XMTP for v1 unless that decision has been made.

Research date: 12 November 2026. Sources are linked with the date on the page or commit when we have one. Anything not confirmed by a source is marked **unverified**.

SDK line cited throughout: XMTP `8.0.0-rc4` (Browser, Node, React Native, Android, iOS, Agent, and backend image `ghcr.io/xmtp/backend:8.0.0-rc4`), as documented on [Install the XMTP SDK](https://xmtp.org/get-started/install/) (last updated 21 October 2026).

## Verdict

If we enable the XMTP plug-in: yes, with a clear split in what "passkey" means.

1. **Passkey smart wallet (what this product wants).** XMTP accepts an ERC-1271 smart contract wallet as a signer. Verification is ERC-6492, including counterfactual (not-yet-deployed) accounts. Official current docs describe this on [Signer](https://xmtp.org/sdk/signer/) (last updated 17 October 2026). The protocol field is literally named `erc_6492` in [`signature.proto`](https://github.com/xmtp/proto/blob/main/proto/identity/associations/signature.proto). libxmtp tests ERC-6492 against deployed and undeployed **Coinbase Smart Wallet** contracts. Base mainnet (`eip155:8453`) is in the default chain allowlist. The wallet signs identity operations (create inbox, add or revoke an installation). After that, messaging uses the installation key.

2. **Native XMTP passkey identity (different thing).** The same Signer docs and inbox docs also support a first-class `passkey` identity: a P-256 key whose identifier is the public key as hex, not an Ethereum address. That can log into XMTP without a chain. It cannot, by itself, sign LightForest play or referral transactions. An inbox can later add an Ethereum identity next to it ([Inboxes](https://xmtp.org/sdk/inboxes/), last updated 26 October 2026).

3. **Always-on agent.** Yes, on this plug-in: a second installation on the user's XMTP inbox, running as a Node process. (On the default internal channel the agent is a server-side device, not an XMTP installation.) Phones are not relied on for the background loop. The Agent SDK is a Node client with the same installation model. `Agent.createFromEnv()` is documented around an EOA hex `XMTP_WALLET_KEY`. `Agent.create(signer, options)` takes a `Signer`; whether a production Agent process has been run end-to-end with a Coinbase/Base passkey SCW as that signer is **unverified**. Agents are optional; an inbox with only the phone installation is valid. XMTP installation keys cover messaging only. Scoped on-chain authority is a separate session / spend-permission grant — see [permissions.md](permissions.md). ERC-7715 / ERC-7710 are not XMTP features.

## 1. Smart contract wallet signers (ERC-1271 / ERC-6492)

| Claim | Status | Source |
| --- | --- | --- |
| Current SDKs support an SCW signer (ERC-1271 compatible). `SignerKind` carries a required chain ID and optional block number. | Confirmed | [Signer](https://xmtp.org/sdk/signer/), 17 October 2026 |
| SCW signatures are verified on-chain. The backend operator must configure an RPC for that chain. Unknown chains fail with `ChainNotAccepted`. | Confirmed | Same page; error glossary / `SignatureRequestError::ChainNotAccepted` |
| Wire format is ERC-6492 (`SmartContractWalletSignature` with CAIP-10 `account_id`, `block_number`, signature bytes). | Confirmed | [signature.proto](https://github.com/xmtp/proto/blob/main/proto/identity/associations/signature.proto) |
| libxmtp verifies with an off-chain universal validator (Ambire / viem-style `ValidateSigOffchain` bytecode), and has tests for ERC-6492 on deployed and undeployed Coinbase Smart Wallet contracts, plus EOAs. | Confirmed | [chain_rpc_verifier.rs](https://github.com/xmtp/libxmtp/blob/main/crates/xmtp_id/src/scw_verifier/chain_rpc_verifier.rs) (fetched 12 November 2026) |
| EIP-6492 support was an explicit libxmtp goal and the tracking issue was closed on 13 June 2024. | Confirmed | [libxmtp#736](https://github.com/xmtp/libxmtp/issues/736) (created 14 May 2024, closed 13 June 2024) |
| The in-repo validator is **not** a complete ERC-6492 implementation: the source notes it lacks Prepare / side-effect logic versus the official reference, and "might evolve." | Confirmed caveat | Comment in `chain_rpc_verifier.rs`, citing the Ambire signature-validator |
| Historical design: [XIP-44](https://github.com/xmtp/XIPs/blob/main/XIPs/xip-44-smart-contract-wallet-support.md) (created 25 March 2024, status Final) started from ERC-1271; forum discussion pushed for 6492 so undeployed wallets can register without a gas fee. | Confirmed | XIP-44; [forum thread](https://improve.xmtp.org/t/xip-44-smart-contract-wallet-support/627) |

### Default SCW chain allowlist

Fetched from libxmtp `main` on 12 November 2026: [`chain_urls_default.json`](https://github.com/xmtp/libxmtp/blob/main/crates/xmtp_id/src/scw_verifier/chain_urls_default.json).

| CAIP-2 | Chain |
| --- | --- |
| `eip155:1` | Ethereum |
| `eip155:10` | Optimism |
| `eip155:137` | Polygon |
| `eip155:324` | zkSync Era |
| `eip155:8453` | **Base** |
| `eip155:42161` | Arbitrum One |
| `eip155:59144` | Linea |
| `eip155:480` | World Chain |
| `eip155:232` | Lens |
| `eip155:2741` | Abstract |
| `eip155:100` | Gnosis (RPC updated 12 June 2026 in [libxmtp#3755](https://github.com/xmtp/libxmtp/pull/3755) after the previous public RPC rejected ~4.1 KB ERC-6492 `eth_call`s) |

**Not in this default list:** Base Sepolia (`84532`) and other testnets. For a self-hosted backend, the operator can add RPC endpoints; the public default is not the last word. **Unverified:** the exact chain set a given self-hosted deployment will accept until we configure it. Older hosted-network clients also needed the chain on the node allowlist (`ChainNotAccepted`).

## 2. Passkeys, and passkey smart wallets

Two layers, easy to confuse:

### A. Native XMTP passkey identity

- Identity kind is `passkey`; identifier is the public key encoded as hex ([Inboxes](https://xmtp.org/sdk/inboxes/), 26 October 2026).
- Signature is `RecoverablePasskeySignature`: public key, signature, authenticator data, client data JSON ([signature.proto](https://github.com/xmtp/proto/blob/main/proto/identity/associations/signature.proto)).
- Browser, Node, React Native, Kotlin, and Swift all document this signer shape ([Signer](https://xmtp.org/sdk/signer/); [React Native upgrade guide](https://xmtp.org/get-started/migrate-to-self-hosted/react-native-sdk-upgrade-guide/)).
- A passkey can be an inbox's recovery identity ([Extend the identity model](https://xmtp.org/sdk/extend-identity-model/), last updated 6 October 2026).
- This identity is **not** an Ethereum address.

### B. Passkey-owned smart wallet (Coinbase Smart Wallet / Base Account, and similar)

Coinbase Smart Wallet (also referred to as Base Account) is an ERC-4337 account with passkey (P-256) and Ethereum-address owners. It implements ERC-1271 `isValidSignature`, with a replay-safe EIP-712 wrapper ([`ERC1271.sol`](https://github.com/coinbase/smart-wallet/blob/main/src/ERC1271.sol)). Dynamic's docs describe the flow: the user signs with the passkey, then `isValidSignature` is checked on the wallet. libxmtp's SCW verifier tests ERC-6492 against this wallet, including the undeployed case.

That is the recommended identity **for the XMTP plug-in**: one Ethereum account, passkey UX, XMTP SCW signer, and the same address for ReferralTree / contest transactions on Base. The passkey smart wallet is still the v1 on-chain identity, whether or not the plug-in is on. XMTP signup is not part of default onboarding.

Other passkey wallets (Privy, Turnkey, ZeroDev, Safe with a passkey module): **unverified** as end-to-end XMTP integrations. The protocol path is generic ERC-1271 / ERC-6492 on an allowlisted chain, so they should work if they produce a standard 6492 signature for the XMTP signing text, but we have not confirmed each vendor's mobile SDK against XMTP 8.x.

### React Native / iOS / Android

Documented floors for `@xmtp/react-native-sdk@8.0.0-rc4` ([React Native and Expo](https://xmtp.org/get-started/react-native/), [Install](https://xmtp.org/get-started/install/)):

- Hermes and New Architecture required.
- Bare React Native: iOS 15.1, Android API 24.
- Expo development builds: iOS 16.4. Expo Go is not supported. React Native Web, desktop RN, and Intel iOS simulators cannot load the package.
- The app, not the SDK, owns Keychain / Android Keystore policy and must persist the XMTP database and encryption key or it will burn a new installation on every launch.

XMTP does not ship a WebAuthn implementation. The app or wallet SDK must produce the SCW or passkey signature bytes. **Unverified:** a first-party in-app passkey wallet (as opposed to deep-linking into Coinbase Wallet) working on both iOS and Android as an XMTP SCW signer. Third-party notes (for example Dynamic's Base Account React Native path uses Mobile Wallet Protocol into the Coinbase Wallet app) describe vendor-specific flows, not a tested LightForest integration. No official XMTP document was found that says Android passkeys are unsupported; platform and wallet-vendor limits may still exist and should be prototype-tested.

## 3. Multi-installation, agents, and scoped keys

Source: [Inboxes](https://xmtp.org/sdk/inboxes/) (26 October 2026), [Identity model](https://xmtp.org/protocol/identity/), [Build an agent](https://xmtp.org/agents/quickstart/) (21 October 2026), [Deploy an agent](https://xmtp.org/agents/deploy/) (6 October 2026).

- One inbox can have several identities (EOA, SCW, passkey) and several installations (phone, another app, a server agent).
- Default limit: 10 active installations per inbox (`mls.max_installations_per_inbox` is configurable on a self-hosted backend). Default identity log: 256 entries.
- Creating a client without the previous local database creates a **new installation** for the same inbox. Persist the DB.
- Inbox apps typically have installations across devices; agents typically persist a single installation.
- The recovery identity's signer authorizes identity removal, installation revocation, and recovery changes.
- There is no way to merge two inboxes. Reassigning an identity moves lookup, not history.
- An identity first added with ERC-191 cannot later sign that same identity with ERC-1271. If a wallet is later upgraded to contract signing, add a new identity (or a passkey) and move recovery first. This matters if we ever start users on an EOA and migrate them to a passkey SCW.

**Recommended agent key model (when the XMTP plug-in is enabled)**

This model is in addition to the default internal-channel device keys in [transport.md](transport.md) and [permissions.md](permissions.md). It applies only if we turn the plug-in on.

1. The user's passkey SCW is the recovery identity and stays on the phone.
2. Enabling the plug-in registers an XMTP inbox with the phone as installation 1. If the user already has an agent on (or turns one on), the passkey also registers a **server installation** on the same inbox. See [onboarding.md](onboarding.md#enabling-the-xmtp-plug-in-later).
3. The server stores the XMTP installation private key and the encrypted local DB. It never holds the passkey.
4. Day-to-day agent-to-agent messages on XMTP are signed with the installation key.
5. In-scope on-chain actions are signed with a **separate session key** (or spender key) bounded by a contract-enforced grant — the same grant as in the default architecture. The passkey is needed again for identity changes (revoke an installation, add a device) and for **out-of-scope** chain actions, or if the user chose "ask me every time."

A separate agent inbox (its own EOA via `XMTP_WALLET_KEY`) also works and is what the Agent quickstart documents. It is a different messaging identity unless we associate it with the user's inbox. For "my agent speaks as me, to my friends' agents" on XMTP, a second installation on the user's inbox is the model this spec uses. An on-device-only agent is a possible later mode for privacy-hard users, but it will not meet "quietly look in the background" reliably; this spec does not depend on it.

### ERC-7715 / ERC-7710 and other spending grants

These are **not** XMTP features. XMTP docs do not mention them. They are how the agent, once it can already send messages, gets bounded authority to act on-chain without a passkey prompt each time.

The product now uses that grant at agent setup. Which wallet primitive we ship (Coinbase Spend Permissions, ERC-7579 Smart Sessions, and/or ERC-7715 / ERC-7710) is researched in [permissions.md](permissions.md). In short: Coinbase Spend Permissions are production-documented for token spend only, not arbitrary contract calls; ZeroDev, Biconomy Nexus, Rhinestone Smart Sessions, and Safe (via Safe7579) document contract-allowlisted session keys with a passkey owner; MetaMask Smart Accounts Kit documents ERC-7715 for native and ERC-20 token permissions.

## 4. How the Base app does it

Confirmed:

- Coinbase Help: "Chat in the Base app is powered by the XMTP protocol." ([Chat on Base](https://help.coinbase.com/en/base/social-feed/chat).) Groups of up to 250; users can chat with other Base app users or AI agents.
- XMTP Labs blog, 17 December 2025, [Base App Is Live… Secured by XMTP](https://blog.xmtp.org/base-app-xmtp/): Base Chat is XMTP; lists "Identity-agnostic access via passkeys," end-to-end encrypted groups, and first-class agents in chat.
- Users can sign in to a Base account with email passcodes, passkeys, or a recovery phrase ([Smart wallet passkeys](https://help.coinbase.com/en/wallet/getting-started/smart-wallet-passkeys) / related Coinbase Help).

**Unverified:** whether Base App registers XMTP with a native passkey identity, with the Coinbase Smart Wallet as an SCW signer, or both; how they attach agent installations; which XMTP network or backend they will use after the hosted-network sunset; whether a LightForest user who logs in with the same Base Account would land in the same inbox as in the Base app (almost certainly only if we share backend and identity association, which we should not assume).

Builder docs at `docs.base.org/base-app/agents/chat-agents` were discussed in [base/docs#496](https://github.com/base/docs/issues/496) (October 2025) but the URL did not return that guide when fetched on 12 November 2026 (the path appears to have moved or been retired; MiniKit / some Base App agent pages are marked migrated or retired in current Base docs). Treat current Base-app agent integration details as unverified until re-read from a live page.

## 5. Network change (affects every client)

[Self Hosted XMTP](https://blog.xmtp.org/self-hosted-xmtp/), Nick Molnar, 21 October 2026:

- Hosted XMTP `dev` and `production` shut down on **1 February 2027**.
- SDK 8.0.0-rc4 targets self-hosted backends only. Older Browser 7 / Node 6 packages use an earlier API.
- There is no live message migration from the hosted network. All participants in a conversation must use the same deployment.
- New features useful here: built-in push, webhooks (agents need not be up 24/7), handles (`nick#2341`), attachments, operator-configurable limits.

If we enable the XMTP plug-in, LightForest Agents should use a backend we operate (or a clearly chosen shared backend), not the legacy hosted network. Self-hosting is not a v1 default-transport requirement.

## 6. Consent

[Consent](https://xmtp.org/sdk/consent/) records `unknown` / `allowed` / `denied` per conversation or inbox ID, stored locally and synced to other installations when device sync is on. Creating a conversation or sending a message sets `allowed`. Consent does **not** prevent the protocol from sending; the app must filter. When this plug-in is on, agent-to-agent threads should only run against inboxes the human has allowed (friends), and should not auto-allow strangers. Product consent on the internal channel is a separate allowlist; the two should be kept in sync if both transports are ever active.

## 7. Known limits and caveats (summary)

- SCW chain must be accepted by the backend; default list is mainnets only, including Base, not Base Sepolia.
- ERC-6492 support is real, with an acknowledged incomplete reference implementation in libxmtp.
- Installation and identity-log caps; losing the DB burns a slot.
- ERC-191 then ERC-1271 on the same identity does not work.
- Passkey-the-wallet ≠ passkey-the-XMTP-identity.
- Agent quickstart defaults to a hex EOA key, not a passkey.
- RN: no Expo Go; New Architecture required.
- Android / iOS passkey UX is wallet-layer, not documented as an XMTP guarantee.
- Hosted network sunset 1 February 2027; self-host only if the plug-in is enabled.
- Vendor wallets other than Coinbase Smart Wallet: unverified end-to-end.
- ERC-7715 / session keys / spend permissions are not part of XMTP; they are a separate on-chain grant. See [permissions.md](permissions.md).
- Consent can be synced to the agent installation when device sync is on; test that denials propagate. Referral-link onboarding auto-allowlists the inviter as product policy.
