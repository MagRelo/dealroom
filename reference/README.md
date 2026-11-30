# Spitshake reference

Reference code for protocol `spitshake/0.12`. Protocol rules are in [docs/spitshake.md](../docs/spitshake.md).

| File | What it is |
| --- | --- |
| [`ticket.ts`](ticket.ts) | Ticket hash (SHA-256 of the canonical line), the EIP-712 `Ticket`, `Settlement` and `Resolution` digests, and the Kernel signature wrap. Based on Play the Cut's `packages/agent/src/ticket.ts` (`spitshake/0.11`, [MagRelo/cut](https://github.com/MagRelo/cut)), with the `nonce` field, domain version `0.12`, and the extended `Resolution`. |
| [`machine.ts`](machine.ts) | The typed state machine: the message union, the phases, pure `reduce` and `tick`, and `replay` over the log. |

The files are not wired into a build. `ticket.ts` imports `viem`, `node:crypto` and a `kernelWalletAddress` helper (Kernel v3.1 CREATE2 address), which the app build provides. Both files type-check under TypeScript `strict` with those dependencies present. `ticketHash` reproduces the test vector in the spec.
