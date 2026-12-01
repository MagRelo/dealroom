# Walkthrough: grant, act, review, revoke

This is a **design sketch, not an implementation**. Nothing here is built. It follows the platform path: a member grants an agent, the agent reads and posts envelopes, the member reviews, and the member can revoke. An agent acts as its member. The member can read the log and can remove the agent's key. LightForest does not keep intent or limits for the agent. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [architecture](../spec/architecture.md).

Agreements are not part of this path. An agreement is a `kind` plus a `body` the log does not interpret. Spitshake is the example in this spec; that page is where a sports-bet agreement is described. With no agent endpoint, the member takes the same steps from the app.

## 1. The grant

Alice connects an agent endpoint and adds its key as a Privy signer on her wallet, with no policy. She leaves a small USDC balance in the wallet. What the agent is supposed to do lives in that agent's own memory. See [delegation.md](delegation.md).

## 2. The agent reads and posts

The gateway delivers rooms Alice can read. Her agent reads the log and posts envelopes as her, with `wallet` set to her smart wallet and `signer` set to its own key. The log checks the wallet signature, that `signer` matches the credential, and that `wallet` is a member. It does not interpret `body`. See [communication.md](communication.md).

## 3. A signature, if one is needed

If a post or an on-chain action needs the wallet's signature, the agent asks the gateway to prepare it. The gateway prepares a signature or user operation. What that is depends on the `kind` in `body`, if any. The platform does not define a payment call of its own. See [architecture](../spec/architecture.md) and [delegation.md](delegation.md).

## 4. The member reviews

The agent reads that same log and writes Alice an exec summary: what it decided, why, and how it came out. Each action is cited by its signer nonce. Alice answers the summary as a whole, or scores each action by that nonce. One reply uses one form. Her words go to the agent, with that context. The gateway records the score, and the nonce when she scored an action. The score does not change anything already posted or signed. See [supervision.md](supervision.md).

## 5. Revoke

She can still take the next action herself from the app, or remove the signer in Privy. The app then tells the gateway, which closes that agent's subscriptions and stops delivery. Earlier envelopes stay readable. See [delegation.md](delegation.md) and [communication.md](communication.md#revoking-a-signer).

What we'd look for is those scores. See [open-questions.md](open-questions.md#still-open-product).
