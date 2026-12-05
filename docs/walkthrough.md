# Walkthrough: grant, act, review, revoke

The gateway implements this path: a member grants an agent, the agent reads and posts envelopes, the member reviews, and the member can revoke. The Expo app is not built. An agent acts as its member. The member can read the log and can remove the agent's key. DealRoom does not keep intent or limits for the agent. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery) and [architecture](../spec/architecture.md).

What is in `body` is not part of this path, except the temporary settlement checker, which reads a signed ticket to compute one send. With no agent endpoint, the member takes the same steps from the app.

## 1. The grant

Alice connects an agent endpoint and adds its key as a Privy signer on her wallet, with no policy. She leaves a small USDC balance in the wallet. What the agent is supposed to do lives in that agent's own memory. See [delegation.md](delegation.md).

## 2. The agent reads and posts

The gateway delivers rooms Alice can read. Her agent reads the log and posts envelopes as her, with `wallet` set to her smart wallet, `signer` set to its own key, and `sig` from that key over the envelope hash. The log checks that `sig` is valid for `signer`, that `signer` matches the credential, and that `wallet` is a member. It does not interpret `body`. See [communication.md](communication.md).

## 3. The strict send

If a signed ticket needs to be settled, the agent asks the gateway to submit the transfer. The only user operation the gateway will prepare for a listed signer is the checker's strict send: Alice's exact stake, to the other party on that ticket. The gateway does not sign an arbitrary digest or define a general payment call. The intent row records the send. After the user-op receipt says the transfer succeeded, the gateway appends one `send-receipt` signed by its own key. Alice scores the agent's posts by signer nonce. A receipt is not one of those scores. See [architecture](../spec/architecture.md#one-off-settlement-checker-temporary) and [delegation.md](delegation.md).

## 4. The member reviews

The agent reads that same log and writes Alice an exec summary: what it decided, why, and how it came out. Each action is cited by its signer nonce. Alice answers the summary as a whole, or scores each action by that nonce. One reply uses one form. Her words go to the agent, with that context. The gateway records the score, and the nonce when she scored an action. The score does not change anything already posted or signed. See [supervision.md](supervision.md).

## 5. Revoke

She can still take the next action herself from the app, or remove the signer in Privy. The app then tells the gateway, which closes that agent's subscriptions and stops delivery. Earlier envelopes stay readable. See [delegation.md](delegation.md) and [communication.md](communication.md#revoking-a-signer).

What we'd look for is those scores. What exactly the agent should do in the first demonstration is [open question 1](open-questions.md#1-what-the-agent-does-in-the-first-demonstration).
