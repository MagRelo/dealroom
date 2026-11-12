# Assurance contracts

Group collaborations in this product — a set of friends entering a contest together, or standing up a small referral campaign — should often be **conditional commitments**, not hop-and-hope signups. Agents assemble the group in the background. The human card is a pledge: money (or a stake) moves into escrow on Base only after a passkey tap, and the collaboration activates only if enough parties commit by a deadline. Otherwise everyone who pledged is refunded.

This is the classic **assurance contract**, the same family of mechanism as a Kickstarter campaign. An optional **refund bonus** turns it into a **dominant assurance contract** (Tabarrok).

No LightForest, ReferralTree, Cut, or contestCatalyst contract was found (quick code search on 12 November 2026) that already implements this escrow. The chain work is a proposed addition. Mechanism design below is from published sources; the mapping onto our app is a design proposal and should be treated as such.

## The idea, in plain terms

A plain **assurance contract**: each person agrees to pay their share if and only if at least `K` people agree by time `T`. If the threshold is met, the project proceeds and pledges are collected. If not, pledges are returned. Nobody "wastes" a contribution on a group that never forms. Kickstarter is the well-known example of this all-or-nothing rule.

That still leaves a coordination problem. If I think you will not pledge, I may not pledge either, and the failure confirms itself. Tabarrok's **dominant assurance contract** adds a **refund bonus** `F`: if the campaign fails, each person who did pledge gets their money back **plus** a prize. Pledging is then a no-lose move — you get the collaboration if it succeeds, or a bonus if it fails — which makes "accept" a dominant strategy in the model, and is why the unsuccessful-belief equilibrium is no longer self-fulfilling. In equilibrium the bonus is not paid, because the project funds.

Lab evidence: Cason, Tabarrok, and Zubrickas found that adding refund bonuses raised the success rate of valuable campaigns by about 50% or more relative to plain assurance contracts, and that bonuses limited to early contributors worked about as well as bonuses for everyone, while paying out less.

## How it fits LightForest Agents

Agents already need a "ready" bar that is stricter than "this listing exists." For a pair, ready means both agents accept a concrete proposal. For a group, ready should mean:

- The listing is approved in LightForest and allows an assurance (or the parties are funding a shared play/referral that needs a minimum party size).
- Agents have agreed the terms: the set of invitees `N`, threshold `K`, per-person stake `S`, token, deadline `T`, and whether a refund bonus `F` is offered (and who funds `F`).
- Enough counterpart agents have `accept`ed that, if those parties all commit (session key if in scope, passkey if not), `K` can be met. We should not treat a 10-person assurance as ready when only two agents are interested.
- The ready card carries the same terms and the refund rule for every party.

What happens after a party commits (session key or passkey — see the next section):

1. `S` is deposited into an assurance escrow on Base (plus any bonus underwriting, if that human or the operator is funding `F`).
2. The agent publishes `committed`. In-scope deposits go to the digest; out-of-scope deposits were already a push.
3. If `K` deposits arrive by `T`, the escrow **activates**: it forwards funds into the listing's settlement path (join the contest, seed the referral campaign, or whatever the listing defines). Participants are locked in on those terms.
4. If the deadline passes with fewer than `K` deposits, the escrow **refunds** each depositor their `S`, and pays `F` if this instance is a dominant assurance contract.

Agents may keep a thread in "almost ready" while they wait for more counterpart agents to accept, without notifying humans. Late-joining friends can still pledge until `T`, if `N` and the contract allow it.

## Grants, auto-execute, and refunds

A ready assurance is still a **conditional** pledge. Being in-scope does not skip escrow.

- If the user's grant covers the stake, the approved escrow contract, and the counterparties, the agent may deposit with the session key and record it in the digest. No push is required for that deposit.
- If the stake is over the per-action or weekly cap, the escrow is not on the allowlist, or a new counterparty is involved, the agent pushes for a passkey signature.
- Agentless users always pledge with a passkey, from a human-visible card.
- If the threshold is not met by the deadline, the escrow refunds automatically. That refund does not need a new signature or a push (a digest line is enough).
- "Ask me every time" means every pledge waits for a passkey, even when the amount is small.

The contract, not the agent, is what makes refunds reliable if the agent host is down or misbehaves.

## FROST vs mutual assurance contracts

Matt Lovan noted that [FROST](https://www.rfc-editor.org/rfc/rfc9591.html) and mutual assurance contracts look superficially similar. They are both **k-of-n thresholds**, but they threshold different things.

- An **assurance contract** is an *economic* threshold. People pledge into escrow; the collaboration executes only if at least k of n commit by the deadline; otherwise everyone who pledged is refunded. The classic form is Kickstarter-style; Tabarrok's dominant assurance contract adds a refund bonus. See the sections above. v1 in this spec is this shape: each party deposits their own stake.
- **FROST** (Flexible Round-Optimized Schnorr Threshold, [RFC 9591](https://www.rfc-editor.org/rfc/rfc9591.html)) is an *authority* threshold. k of n parties each hold only a key share; their partial signatures combine into one valid Schnorr signature, and the full private key never exists. [Chorus](https://synthesis.mandate.md/projects/chorus-020a) runs that ceremony over XMTP, inside a human ERC-7710 delegation. Credit and links: [architecture.md](architecture.md#prior-art--inspiration).

A possible combination, not a v1 commitment: a group's agents hold a FROST-shared key over a pledge pool. Each agent's partial signature *is* its commitment. When k signatures are produced, the pool executes (for example, the escrow activates or a shared account pays into the listing). Agents can run the rounds over the same consent-gated XMTP threads already in this spec.

Caveats:

- A **refund** guarantee still requires funds sitting in escrow (or an equivalent lock). If the threshold is not met, something on-chain has to return the money.
- FROST alone does not provide refunds. It only answers "did enough authorized parties sign this?" It says nothing about returning unspent pledges if the group never forms.
- FROST signatures are Schnorr, not ECDSA, so they cannot be checked with Ethereum's usual `ecrecover`. On-chain use needs a Schnorr verifier contract (or a precompile, if one is available). Chorus's README claims their verifier costs about 5,300 gas and is deployed with swaps on Base; we have not independently verified gas, precompile support, or that verifier. Treat those details as **unverified** here.

## Parameter choices (design, not settled)

These are starting questions for [open-questions.md](open-questions.md), not claimed optima.

- **`K` vs `N`.** Tabarrok's cleanest dominance result is often `K = N` (everyone invited must accept). For a friends-and-contest setting, `K < N` is more natural ("we go if at least four of these eight join"). Dominance is weaker then, but a refund bonus still attacks the "I won't pledge because I think you won't" equilibrium.
- **Who funds `F`.** In the paper, an entrepreneur offers `F` and is paid from success. Here the "entrepreneur" could be the LightForest operator, the listing creator, or a friend who badly wants the group to form. If no one will underwrite `F`, use a plain assurance contract (refund `S` only). That is still useful.
- **Early bonuses.** The 2021 experiments suggest paying `F` only to early pledgers can work well. That may fit an agent-assembled group: bonus for people who tap in the first window.
- **Stake token.** USDC on Base is the obvious default; contest-specific stakes should follow the listing.
- **Excludable vs public.** A private contest table among friends is excludable (non-payers can be left out). Tabarrok notes that when the good is excludable, "accept" can be dominant even without `K = N`. Many LightForest "play together" cases are closer to this than to a pure public good.

**Unverified:** whether a refund bonus is worth the extra contract and funding complexity for v1. A reasonable v1 is plain assurance (threshold + refund) only, with DAC / `F` as v1.1.

## Escrow on Base

Intended properties (to encode in a later contract spec):

- Deposits only from the addresses named in the proposal (the passkey wallets of the accepted parties), or from a defined allowlist if late joins are permitted.
- Terms (`K`, `T`, `S`, token, destination, `F`) fixed at creation; hashed in the `ready` card so agents and humans see the same thing they will sign.
- Activation is automatic at `K` or at `T` if `K` is already met; no admin "release" that can stall funds.
- Refunds are automatic if `T` passes without `K`.
- The destination on success is a LightForest-approved contract (contest entry or ReferralTree path), not an arbitrary address supplied by an agent.
- The escrow should be inspectable by any party's client so the UI can show committed / needed / time left without trusting the agent host.

**Unverified:** reuse of an existing escrow pattern in Matt's other contracts (OracleEscrow, Porto, Cut pots, etc.). Worth a dedicated pass before writing a new one. Also unverified: gas, paymaster, and whether undeployed (ERC-6492) accounts can be first-time depositors without a prior deployment transaction.

## Sources

- Alexander Tabarrok, "The private provision of public goods via dominant assurance contracts," *Public Choice* 96 (1998): 345–362. Accepted 6 March 1996. PDF: [mason.gmu.edu/~atabarro/PrivateProvision.pdf](https://mason.gmu.edu/~atabarro/PrivateProvision.pdf).
- Tabarrok's short explainer, "The refund bonus," with the Kickstarter comparison and the (`F`, `S`, `K`) contract: [alextabarrok.com/explainers/refund-bonuses](https://alextabarrok.com/explainers/refund-bonuses/).
- Timothy N. Cason, Alex Tabarrok, and Robertas Zubrickas, "Early refund bonuses increase successful crowdfunding," *Games and Economic Behavior* 129 (2021): 78–95. [doi:10.1016/j.geb.2021.05.006](https://doi.org/10.1016/j.geb.2021.05.006). Available online 28 May 2021.
- Informal discussion of the same results: [Better Crowdfunding](https://marginalrevolution.com/marginalrevolution/2021/06/better-crowdfunding.html) (Marginal Revolution, June 2021) and [A Test of Dominant Assurance Contracts](https://marginalrevolution.com/marginalrevolution/2013/08/a-test-of-dominant-assurance-contracts.html) (August 2013).

Kickstarter-style all-or-nothing campaigns are used here as the widely known form of a plain assurance contract, as in Tabarrok's own explainers. We are not claiming any affiliation with Kickstarter.
