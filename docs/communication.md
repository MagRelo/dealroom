# Transport

**Communication layer: TBD.**

This spec does not choose a messaging or transport protocol. Human chats, the agent's messages to its own user, a small group status, suggestions, approval requests, and digests still need a communication layer; that choice is left open. Do not assume a particular stack, backend, or encryption protocol.

The rest of the product design is unchanged: a passkey smart wallet on the phone, an optional server-side first-party agent the user authorizes with that passkey and can revoke, a one-time ERC-7715 spending grant, and the LightForest allowlist. See [architecture.md](architecture.md).

Friends already message each other, and the agent only joins that inbox if the user explicitly says so. A yes from the passkey is what lets the agent read the thread; taking that authorization back is what stops it.
