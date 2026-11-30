> **Archived — not the current design.** Kept as prior art. See [prior-art/README.md](README.md) for why it was archived and [the main README](../README.md) for the current design.

# Opportunities

In v1, an opportunity is less a one-off deal agents hunt for, and more a **dynamic recurring subscription** a group of friends already shares. Think of a fantasy league, a weekly night, a seasonal run: the same circle, a deadline that comes back around, and each person's agent helping them get in, pay, and finish their part before time is up.

Humans are interrupted only when something needs them — a judgment, a pick to confirm, or a reminder they asked for. A turned-on agent applies the user's [profile and per-opportunity preferences](preferences.md), including pick style and auto-renew, before it nudges or acts. Users without an agent still sit in the group chat and handle the cycle themselves.

This is a design proposal, not an implementation. Anything about a particular external service, especially whether we can act on it rather than only deep-link to it, is marked **unverified**.

## The shape of an opportunity

An opportunity record, owned by a friend group, should carry at least:

- **A name and the group** it belongs to.
- **The external service** it points to: a name, a URL, and, if we ever have one, how the agent may act there.
- **A cadence:** weekly, seasonal, or both (a season buy-in with weekly deadlines inside it).
- **A deadline rule** for each cycle, in a timezone the group understands.
- **A fee**, if any, for a cycle or for the season.
- **A renewal default:** auto-renew, or re-confirm each cycle.

Each cycle then has **per-member status**: in or out, paid or not (when a fee is due), and whether the cycle task is done — for a fantasy league, whether the lineup is set.

A starting sketch (ids and field names are **unverified**):

```json
{
  "id": "lf:group:sunday-fantasy:2026",
  "title": "Sunday fantasy",
  "group": "group-id",
  "external": {
    "name": "the league's fantasy service",
    "url": "https://…",
    "agent_can": "unverified"
  },
  "cadence": "weekly",
  "season": { "start": "2026-09-07", "end": "2027-01-11" },
  "cycle_deadline": { "tz": "America/New_York", "weekday": "Sunday", "time": "13:00" },
  "fee_usd": 0,
  "renewal_default": "auto"
}
```

The same shape can cover other friend-group nights (a weekly tee time, a seasonal poker run). The fantasy league is the worked example below, not the only kind.

## Worked example: a fantasy league

Matt's group uses an external fantasy sports service. They already know they are in the league. What usually slips is the weekly deadline: someone forgets to join, to pay a buy-in, or to set a lineup, and the table feels incomplete.

Each member's agent, if they turned one on, treats every week as a cycle:

1. **Nudge before the deadline.** "Lineups lock Sunday at 1pm. You are in, but your roster is not set." Quiet hours may defer that push; they do not cancel the work.
2. **Join or pay**, when a fee is due and the [available balance](permissions.md) under the ERC-7715 grant covers it. If it does not, show the cycle as above budget and do not pretend the agent can pay. See [budget-gated eligibility](preferences.md#budget-gated-eligibility).
3. **Suggest picks** from that person's [pick style](preferences.md) and notes — safer, more upside, a standing "never start a player on bye," a lock on a favorite, a short free-text instruction. The suggestion is a card the human can accept, tweak, or ignore.
4. **Confirm.** Once the lineup is in (or the human has said they will handle it), the agent updates the member's status and, if useful, writes a digest line.

**Auto-renew vs re-confirm.** If this opportunity is set to auto-renew, a member who was in last cycle stays in, and the agent goes ahead with pay and picks (still confirming a lineup, unless the user has said not to bother them). If it is set to re-confirm, the agent asks "are you in this week?" and does not pay or post a lineup until they say yes. A person can also sit a cycle out without leaving the group.

The group chat sees a simple roster: who is in, who has paid, who has a lineup set, and a count against the deadline — "6 of 8 lineups are in." That is the whole [group-coordination surface](agent-protocol.md#a-tiny-group-surface). Agents do not negotiate this with each other; they each help their own person, and the group can see how it is going.

## Acting on an external service

This is the honest limit. Many fantasy platforms, booking sites, and similar services do **not** offer a documented API for joining, paying, or setting a lineup. Until we have verified one for a service the group actually uses, the agent should **remind and deep-link**, not claim it acted.

- **Remind and deep-link** is always available: a nudge, a link to the league or the payment page, a suggested lineup the human pastes or taps through.
- **Join, pay, or set a lineup in the agent's own hands** is **unverified** per service. Do not build v1 as if every external site will let a session account sign the user up. If we later find a real API, or a way to pay a LightForest-side fee on Base under the ERC-7715 grant, we can upgrade that opportunity's `agent_can` and say so clearly.
- The agent must never write a digest line that says "paid" or "lineup set" unless it actually did that, or the human confirmed they did.

Which services (if any) we can act on in the demo is an [open question](open-questions.md).

## The cycle loop

Run this on a schedule as deadlines approach, not in the human chat UI.

```mermaid
flowchart TD
  OPP[Group opportunity: cadence, deadline, external service]
  PREF[Effective preferences: pick style, renew, notify]
  BAL[Available balance under ERC-7715]
  ST[This member's status: in / out / paid / lineup]
  FILT{Muted, or fee above budget?}
  LABEL[Show above budget — top up to stay in]
  JOB{What is still open before the deadline?}
  NUDGE[Nudge the user, deep-link if needed]
  PAY[Join or pay, only if the service allows it and the grant covers it]
  PICKS[Suggest picks from pick style]
  CONF[Confirm, update group status, digest]
  NONE[Silence]

  OPP --> ST
  PREF --> ST
  BAL --> FILT
  ST --> FILT
  FILT -->|muted| NONE
  FILT -->|fee above budget| LABEL
  FILT -->|ok| JOB
  JOB -->|not in, or not paid, or lineup unset| NUDGE
  JOB -->|fee due and actionable| PAY
  JOB -->|picks still needed| PICKS
  PAY --> CONF
  PICKS --> CONF
  NUDGE --> CONF
```

1. **Load the opportunity and this cycle's deadline.** Drop cycles that are over, or that this person has muted.
2. **Hard filters.** Apply [effective preferences](preferences.md): mute, blocked types, the weekly suggestion cap unless `notify: always`. If a fee is above the available balance, do not hide the cycle; mark it not actionable and label it **"above your budget — top up to stay in."**
3. **Read status.** In, out, paid, lineup set — including what the human already did by hand on the external site, when we can see it. **Unverified:** whether any given service will tell us that.
4. **Do the job, in order:** nudge, join or pay if we can and the grant covers it, suggest picks, confirm. If we cannot act on the service, skip to remind-and-deep-link.
5. **Update the group status** for this member only, and write a digest line when something actually happened.
6. **Stop at the deadline.** A late nudge after lock is just noise. Sit out cleanly; the next cycle can pick them up again if they auto-renew or say yes.

There is no agent-to-agent probe or accept step in this loop. See [agent-protocol.md](agent-protocol.md).

## Interrupt policy: push vs digest vs silence

- **Push** — a deadline is close and something is still open (not in, not paid, lineup unset); the agent needs a yes (re-confirm, or a pick the user has to approve); or the opportunity is `notify: always`. One notification, not a stream. During quiet hours, queue the push rather than sending it or dropping it.
- **Digest** — payments or confirmations that already happened under the grant; low-urgency cards when `notify` is `digest_only`.
- **Silence** — muted opportunities, finished cycles, and members who are cleanly out this week.

The human can mute an opportunity, change pick style or auto-renew, and give thumbs up/down plus a "why" on a nudge or a suggested lineup. See [preferences.md](preferences.md#learning-from-feedback).

## Later

Finding *new* nights — scoring play versus referral, packaging an [assurance contract](assurance-contracts.md) so a group forms only if enough people pledge, a [FROST subscription pool](frost-subscription-pool.md) that books from a shared pot — is out of the v1 loop. Those docs remain as later extensions. v1 assumes the group already has the subscription, and that the work is getting everyone through each cycle on time.
