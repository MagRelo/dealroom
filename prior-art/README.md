# Prior art (archived)

**Nothing in this folder is the current design.** These docs come from earlier versions of the LightForest Agents spec, from 12 to 29 November 2026. They are kept for their research and ideas. Each one was moved here with `git mv`, so `git log --follow` shows its full history. For the current design, start at the [main README](../README.md).

Why each doc was archived:

| Doc | Why |
| --- | --- |
| [architecture.md](architecture.md) | Built around a passkey smart wallet on the phone, an ERC-7715 session account, and a recurring-opportunity loop. Replaced by the README's architecture section, plus [identity](../docs/identity.md) and [delegation](../docs/delegation.md). |
| [permissions.md](permissions.md) | Research on ERC-7715 / ERC-7710 grants and wallet support. Agent delegation now goes through Privy signers ([delegation.md](../docs/delegation.md)). Still useful background on the 7715 / 7579 standards and on Trust Zones. |
| [onboarding.md](onboarding.md) | Referral-link signup, a passkey wallet, an ERC-7715 grant, and Coinbase Onramp. Login is now Privy ([identity.md](../docs/identity.md)). The "ask only when it's needed" idea carried over. |
| [agent-protocol.md](agent-protocol.md) | Message kinds for the recurring-subscription loop (cycle nudges, pick suggestions). Messaging between agents is now Spitshake, and the channel is a Postgres append-only log ([communication.md](../docs/communication.md)). |
| [opportunity-discovery.md](opportunity-discovery.md) | Opportunities as dynamic recurring subscriptions, with a fantasy-league example. That was a use case, not the current product's core. |
| [preferences.md](preferences.md) | A two-layer user and per-opportunity preference model, pick style, budget-gated eligibility. Tied to the opportunity loop. |
| [assurance-contracts.md](assurance-contracts.md) | Threshold commitments with escrow and refunds, plus the "anonymous threshold" idea. Group votes now use Semaphore-style voting ([voting.md](../docs/voting.md)). Its "yes-only" mode is the descendant of the anonymous-threshold idea. |
| [frost-subscription-pool.md](frost-subscription-pool.md) | Equal dues in a shared pot, with a FROST quorum to book from it. An extension that was never part of the core. Inspired by Chorus (below). |
| [social-pressures.md](social-pressures.md) | Social nudges in a friend group (going first, no-shows, reciprocity), framed around opportunities and cycles. The core idea, that the product should work *with* social habits, now lives in [design-principles.md](../docs/design-principles.md). |
| [mobile-release.md](mobile-release.md) | Expo / EAS builds, TestFlight, Play internal testing, and store policy. Operational rather than product design. It predates Privy, whose Expo SDK also needs a development build. Restore it when we plan a release. |
| [open-questions.md](open-questions.md) | Open questions for the designs above. Current questions are in [docs/open-questions.md](../docs/open-questions.md). |

Removed rather than archived: `docs/compatibility.md`, a stub saying the transport compatibility research had been withdrawn. It had no remaining content, and it's still in git history.

## External prior art

[Chorus](https://synthesis.mandate.md/projects/chorus-020a) won 1st place in the Agents That Cooperate track at the Synthesis hackathon. The official listing credits **0x471_agentalpha's team**. The repository is [trionlabs/chorus](https://github.com/trionlabs/chorus), with GitHub contributor [0x471](https://github.com/0x471), and [Yaman Can](https://yamancan.com/work/chorus) has a public write-up. In Chorus, agents run a [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) threshold-signing committee inside a human-signed ERC-7710 delegation, over an encrypted, consent-gated message transport. It inspired the FROST pool and group-pledge ideas above. We have not confirmed whether those names refer to the same person.
