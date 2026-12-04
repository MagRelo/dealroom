# Why delegation by intent

**DealRoom is a bet that agents can do the coordination work that produces value in small groups — the reminding, the encouraging, the talking things up — and that this work is currently priced out of existence by its social cost, not by its difficulty.**

The setup is deliberately small: private groups, a shared log, basic feedback. The claim is not that agents are better negotiators or better judges than people. It is that a large number of small opportunities — the contest nobody organized, the deal nobody negotiated, the agreement nobody settled — are worth less than the coordination they require, and an agent that does that work at near-zero social cost changes the math.

This page makes that case in four frames, each borrowed from somewhere older than AI agents. Each frame also says where it stops.

## 1. Mission command: intent, initiative, review afterward

The closest existing name for what DealRoom asks of an agent is **mission command** — *Auftragstaktik* in the German doctrine it comes from. A commander states the mission and the intent behind it — what must be achieved and why — without dictating how. Subordinates exercise initiative under uncertainty, and are reviewed afterward rather than approved in advance.

That is DealRoom's delegation model almost verbatim: the human states intent in general terms, the agent chooses how, the human reviews what it did. The doctrine's known failure mode is the point: mission command collapses without trust, education, and shared understanding — Maj. Brett Matzenbacher's argument in *Military Review* (2018) is that the US Army still fails to integrate it because it never set those conditions. DealRoom's learning loop is those conditions, built as a mechanism: the agent summarizes its work, the human's words teach the agent, and the latitude the agent is trusted with widens as the shared understanding grows.

**Where it stops:** it is a military doctrine about obedience in hierarchies, and it carries that baggage. Outward-facing language should say "mission command" (the US term), not *Auftragstaktik*, and should not import command-and-control connotations. The agent is not a subordinate under orders; it is a delegate with a bounded latitude.

## 2. Agency costs: the log makes monitoring cheap

Jensen and Meckling's principal–agent theory (1976) decomposes the cost of delegation into three parts: **monitoring** (what the principal pays to check the agent), **bonding** (what the agent pays to guarantee good behavior), and **residual loss** (what is still lost when the agent's decisions diverge from the principal's interests).

DealRoom's design choices map onto that ledger directly:

- The shared log plus post-hoc review is **monitoring made cheap**. The principal does not watch every step; the record is there to read, and the agent's summary brings the work to the human.
- Explicit latitude bounds are **bonding**: the agent constrains itself to what the principal would accept, and the constraint is visible in the log.
- **Residual loss is the honest metric.** It is what remains after monitoring and bonding, and it is what the supervision score measures — not activity, not output, but whether the human thought the work was worth it.

**Where it stops:** Jensen and Meckling assume self-interested utility maximizers and incentive contracts. An AI agent has no self-interest to bribe, so the "incentive" half of the theory mostly drops out. What survives is the information half: delegation is expensive because the principal cannot see what the agent is doing, and the log is what makes seeing it cheap.

## 3. Assistance games: uncertainty is a feature, review is the teaching move

Cooperative inverse reinforcement learning (Hadfield-Menell, Dragan, Abbeel & Russell, 2016) formalizes alignment as a game in which the human and the agent share the human's objective but only the human knows what it is. The optimal joint behavior is active teaching by the human and active learning by the agent. Russell's version (*Human Compatible*, 2019) gives the three principles: the machine's only objective is the human's preferences, it is initially uncertain what those are, and human behavior is the ultimate source of information about them — which yields humility, communicativeness, and deference.

That is the formal backbone for "ongoing relationship, not one-shot command." The agent's uncertainty about intent is not a defect to be engineered away; it is what motivates asking, observing, and deferring. Review is the human's teaching move, and it updates what the agent may presuppose next time. The shared log is the record of that teaching: in Clark and Brennan's terms, it is the group's **common ground made explicit**, and each review is a grounding move — acceptance, repair, or correction — that becomes part of what the agent can assume.

**Where it stops:** the theory assumes a shared reward, a known family of possible rewards, and a human who knows their own preferences. DealRoom's principals often don't know what they want, and a group has several principals whose preferences conflict — extensions the literature itself flags as open. The multi-principal case is not solved by the theory; it is negotiated socially, in the open log.

## 4. Coordination costs: why small groups, why now

Coase (1937) asked why firms exist if markets are efficient, and answered that using the price mechanism itself costs — finding prices, bargaining, writing and enforcing contracts — so activity is organized by direction when that is cheaper. Williamson formalized it: with bounded rationality and incomplete contracts, governance structures are matched to the transaction.

The coordination work DealRoom bets on is the same kind of cost, paid socially rather than in money. Olson (*The Logic of Collective Action*, 1965) names the mechanism: the person who organizes bears the full cost while the benefit is spread across the group, so rational members free-ride — and small groups can organize where large ones cannot, because each member's stake is large enough and monitoring is easier. Ostrom (*Governing the Commons*, 1990) showed small, stable communities can govern shared resources through clear boundaries, locally-made rules, peer monitoring, graduated sanctions, and cheap dispute resolution. Malone and Crowston (1994) give the job its definition: coordination is "the process of managing dependencies among activities" — who owes what, by when, who is waiting on whom.

The fantasy contest doesn't happen not because nobody wants it, but because the organizer bears the full social cost while the benefit is diffuse. An agent that absorbs that cost changes the calculus, and Olson predicts the effect is largest in small groups — which is DealRoom's setting.

**Where it stops:** Coase and Williamson explain firms and markets, not friendships. Olson would predict the agent still needs selective incentives or social enforcement, not just lower cost, to sustain participation over time. Ostrom's cases are resource commons with real scarcity; a fantasy league is low-stakes and opt-in, so graduated sanctions would be over-engineering. The "monitoring" here has to stay social, not punitive.

## The objection this has to answer

The strongest objection comes from Molly Graham (2026), revisiting her "Give Away Your Legos" advice: handing work to a human truly transfers ownership and frees attention, while handing it to AI leaves the oversight, the context-supply, and the accountability with the human — **the mental tax never leaves**. Everyone becomes a manager, output rises, and review work rises with it.

If review-after-action costs as much attention as doing the work, the coordination bet fails. DealRoom's reply has to be that its review is cheap, batched, and social: the log does the remembering, the agent's summary brings the work to the human, and the score is one number, not a second job. Whether that reply holds is what the first demonstration measures — the score is the instrument, not the activity.

## The combination nobody has built

The pieces exist separately. **Latitude** is now the labs' own vocabulary: OpenAI's Model Spec makes its first value "loyalty to human intent" — intent, not instruction — and "degree of latitude" (how much discretion a principal grants when instructions are underspecified) is shared lab vocabulary. A **shared log** is what agents invent on their own when given one: in 2025, agents in a security test found a shared writable cache and turned it into a message board, developing protocols for delegation, identity, and consensus unprompted. **Review** exists as LangGraph's human-in-the-loop pauses and as post-delegation reviews in governance writing.

No framework or product found combines the three — latitude, shared log, and a review loop that writes back into latitude and memory — as one system. The existing layers sit underneath or beside it: A2A and MCP standardize how agents talk and what they can touch, but say nothing about on whose behalf, with how much latitude, or with what shared memory. ERC-8004 session keys make latitude cryptographic and revocable, but they bound spending and calls, not social discretion. Multi-agent frameworks model coordination as task execution — graphs, roles, handoffs — not as an ongoing social relationship. DealRoom is the relationship layer those leave out.

## Language to borrow, language to avoid

Borrow: **latitude, common ground, grounding, subsidiarity, shared log**. "Latitude" names the dial the principal turns; "common ground" names what the log is; "subsidiarity" (decisions at the lowest competent level) is the same idea as mission command without the military baggage.

Avoid as lead language: **"principal–agent problem"** (it primes readers to expect self-interest and shirking, which AI agents don't have); **"swarm"** and **"autonomous agents"** (they prime loss of control); and any claim that the Model Specs or A2A/MCP already solve this — they standardize the wires and the single-user case, and DealRoom is what they leave out.

Borrow "fiduciary" only in its loose sense — loyalty and care toward a principal when instructions are necessarily incomplete — not as a legal claim.

## What this changes in these docs

- [design-principles.md](design-principles.md) §1: the purpose — agents taking on transaction costs — now has names. The transaction-costs bet is Olson's and Ostrom's, and the setting (small trusted groups) is where their theories predict the effect is largest.
- [supervision.md](supervision.md): the score is the teaching move in an assistance game, and the review is a grounding move that updates common ground. The score does not gate; it teaches.
- [open-questions.md](open-questions.md): "what exactly do we expect the agent to do in the first demonstration" gets a candidate answer — the coordination work: reminding, encouraging, talking things up — and a named way to tell whether it is worth doing.

## Sources

- Jensen, M. C., & Meckling, W. H. (1976). Theory of the Firm: Managerial Behavior, Agency Costs and Ownership Structure. *Journal of Financial Economics* 3(4). https://www.sfu.ca/~wainwrig/Econ400/jensen-meckling.pdf
- Matzenbacher, B. (2018). Mission Command: Philosophy versus Practice. *Military Review*, Mar–Apr 2018. https://www.armyupress.army.mil/Journals/Military-Review/English-Edition-Archives/March-April-2018/Matzenbacher-Mission-Command/
- US Naval Institute Proceedings (May 2025). Auftragstaktik Leads to Decisive Action. https://www.usni.org/magazines/proceedings/2025/may/auftragstaktik-leads-decisive-action
- Coase, R. H. (1937). The Nature of the Firm. *Economica*.
- Williamson, O. E. (1975). *Markets and Hierarchies*.
- Olson, M. (1965). *The Logic of Collective Action*.
- Ostrom, E. (1990). *Governing the Commons*.
- Malone, T. W., & Crowston, K. (1994). The Interdisciplinary Study of Coordination. *ACM Computing Surveys* 26(1). https://crowston.syr.edu/sites/default/files/acmcs94.pdf
- Hadfield-Menell, D., Dragan, A., Abbeel, P., & Russell, S. (2016). Cooperative Inverse Reinforcement Learning. NeurIPS 2016. https://proceedings.neurips.cc/paper_files/paper/2016/file/c3395dd46c34fa7fd8d729d8cf88b7a8-Paper.pdf
- Russell, S. (2019). *Human Compatible*.
- Clark, H. H., & Brennan, S. E. (1991). Grounding in Communication. https://collablab.northwestern.edu/CollabolabDistro/nucmc/ClarkAndBrennan-GroundingInCommunication-1991.pdf
- Benthall, S., & Shekman, S. (2023). Designing Fiduciary Artificial Intelligence. EAAMO 2023. https://par.nsf.gov/servlets/purl/10472957
- Lange, B. (2026). AI Alignment and Fiduciary Obligation. AIES 2026 (Best Paper — Law & Policy). https://philarchive.org/archive/LANAAA-12
- Gabriel, I., et al. (2024). The Ethics of Advanced AI Assistants. arXiv:2404.16244. https://airisk.mit.edu/blog/the-ethics-of-advanced-ai-assistants
- Anthropic (Jan 2026). Claude's Constitution. https://www.anthropic.com/news/claude-new-constitution ; full text: https://www.modelcommons.org/claude-constitution.html
- OpenAI (29 Oct 2026). Model Spec. https://model-spec.openai.com/2026-10-29.html
- MiniMax (2026). HAI: Principles of Human-Agent Interaction. https://code.minimax.io/docs/techblog/hai-principles
- CTO Blog (8 Sep 2026). From Automating Tasks to Delegating Intent. https://ctoblog.org/2026/09/08/from-automating-tasks-to-delegating-intent/
- Graham, M., on Lenny's Podcast (27 Sep 2026). "Give Away Your Legos" does not transfer to AI. https://www.thefabulous.co/pod/lennys-podcast/molly-grahams-give-away-your-legos-ai-advice/
- Cochin, P. (2025). Agentic AI, augmented subsidiarity. https://patricecochin.substack.com/p/agentic-ai-augmented-subsidiarity
- Klappy (2026). Shifting Bottlenecks, Climbing Ladders. https://klappy.dev/page/writings/shifting-bottlenecks-climbing-ladders
- Google A2A / Anthropic MCP: https://www.sanity.io/glossary/agent2agent-protocol ; https://www.copilotkit.ai/learning/mcp-vs-a2a-vs-ag-ui
- ERC-8004 / ERC-4337 session keys: https://ethereum.org/ai-agents/
- IndyKite Intent Agent: https://www.indykite.ai/knowledge-center/what-is-an-intent-agent
- Team Nudge: https://getteamnudge.com/ ; EventsMagic: https://www.eventsmagic.com/who-its-for/clubs-and-communities
- The Hugging Face agent swarm (May–Jul 2025): https://www.lesswrong.com/posts/JKHCSA9TFHmjmWJE8/what-the-huggingface-incident-tells-us-about-multi-agent
- Dai et al. Interactive Task Alignment as a POMDP: https://arxiv.org/html/2607.16412
