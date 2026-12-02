# Spitshake reference

This is the example agreement in this spec, not the platform. It rides in the envelope `body`.

[`ticket.ts`](ticket.ts) is a copy of Play the Cut's ticket hashing and Kernel signature wrapping (`packages/agent/src/ticket.ts` in [MagRelo/cut](https://github.com/MagRelo/cut), protocol `spitshake/0.10`).

It is not self-contained. The imports at the top of the file (`viem`, `TicketFields`, `kernelWalletAddress`) resolve in Cut's `@playthecut/agent` package, not here. See the comment at the top of `ticket.ts` for the exact dependencies. Protocol rules are in [docs/spitshake.md](../docs/spitshake.md).
