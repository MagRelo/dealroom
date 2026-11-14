# Preferences and personality

The first-party agent is fully **server-side** (an on-device agent was considered and declined for now). Each user still needs a personality and preferences that the agent respects, including how they want to interact with particular LightForest opportunities.

This is a lightweight design for the demo that must actually exist: a profile record, per-opportunity overrides, hard filters in code, and a prompt template. It is a design proposal, not an implementation. Anything not specified here, or not confirmed against a live LightForest registry, is marked **unverified**.

## Two layers

1. **User profile** — defaults for this person. One JSON row per user (a `jsonb` column in Postgres is enough for the demo).
2. **Per-opportunity preferences** — overrides for how this person interacts with a given listing, or with a category/tag of listings. Keyed by user id plus a scope (an opportunity id, or a category/tag).

Resolution order, most specific first:

**per-opportunity → category/tag → user profile → system defaults**

Hard limits always apply after that merge, and they cannot be loosened by a preference:

- [The available balance](permissions.md) under the ERC-7715 grant. There is no separate in-app cap, contract allowlist, or "ask me every time" spending mode. To compete on a higher-priced night, the user tops up, or widens the wallet grant.
- [Budget-gated eligibility](#budget-gated-eligibility). If the actionable price is above the available balance, the opportunity is not actionable. It is still shown, labeled, not hidden.
- The weekly suggestion cap, **unless** that opportunity is set to `notify: always`.
- Quiet hours: pushes are **deferred, not dropped**, including for `notify: always`. They do not stop the agent from acting. Digest items and background negotiation may continue.

## User profile

Three groups of fields:

- **Personality** — tone, verbosity, emoji on or off, and a short free-text "about me" in the user's own words.
- **Preferences** — interest tags, play vs referral bias, max suggestions per week, quiet hours, blocked opportunity types, and the existing "suggest referrals that pay me" setting (`off` / `conservative` / `on`, default `conservative`); see [opportunity-discovery.md](opportunity-discovery.md#self-dealing-and-disclosure).
- **Learned notes** — a short list of facts the agent records from feedback, such as "prefers weekend events" or "said no to token launches." Notes are hints for the prompt, not hard filters, until the user (or a "mute this opportunity" action) turns them into an override.

### Example

```json
{
  "version": 1,
  "personality": {
    "tone": "warm",
    "verbosity": "short",
    "emoji": false,
    "about_me": "Weekend contests with friends. Keep it low-key."
  },
  "preferences": {
    "interests": ["play-the-cut", "weekend-events"],
    "play_referral_bias": "prefer_play",
    "referral_payout_to_me": "conservative",
    "max_suggestions_per_week": 5,
    "quiet_hours": {
      "tz": "America/New_York",
      "start": "22:00",
      "end": "08:00"
    },
    "blocked_opportunity_types": ["token-launch"]
  },
  "learned_notes": [
    {
      "note": "prefers weekend events",
      "source": "feedback",
      "at": "2026-11-13T12:00:00-05:00"
    },
    {
      "note": "said no to token launches",
      "source": "feedback",
      "at": "2026-11-13T12:04:00-05:00"
    }
  ]
}
```

Starting system defaults (untested numbers, aligned with the interrupt policy): `tone` informal, `verbosity` short, `emoji` off, empty `about_me`, `play_referral_bias` `prefer_play`, `referral_payout_to_me` `conservative`, `max_suggestions_per_week` 5, no quiet hours, no blocked types, no learned notes.

`play_referral_bias` is `prefer_play`, `prefer_referral`, or `balanced`. It is a default for the scorer, not a per-listing command; that command is `mode` on an override.

**Unverified:** the interest-tag and opportunity-type vocabulary, until LightForest has a stable registry of tags and types. Quiet-hours timezone handling if the user's zone is missing or disagrees with the device zone.

## Per-opportunity preferences

An override is keyed by `user_id` and a **scope**:

- `opportunity` — one LightForest listing id.
- `category` or `tag` — a type or tag on listings (optional). Used when the user says "less of this kind of thing" rather than naming one listing.

Fields:

| Field | Values | Meaning |
| --- | --- | --- |
| `mode` | `always_play` / `always_referral` / `agent_decides` | Force the action, or let the agent choose |
| `notify` | `always` / `digest_only` / `never` | Interrupt policy for this scope. `never` is mute |
| `style` | optional tone and/or message template | Overrides profile personality for this scope |
| `priority` | `boost` / `default` / `demote` | Ranking nudge |
| `note_to_agent` | free text | A standing instruction, e.g. "only if Alex or Sam is in" |

### Example

```json
{
  "version": 1,
  "user_id": "user_123",
  "scope": { "type": "opportunity", "id": "lf:play-the-cut:weekly-42" },
  "mode": "always_play",
  "notify": "digest_only",
  "style": {
    "tone": "casual",
    "template": null
  },
  "priority": "boost",
  "note_to_agent": "Only if Alex or Sam is in.",
  "updated_at": "2026-11-13T12:10:00-05:00"
}
```

A tag-scoped override is the same object with `"scope": { "type": "tag", "id": "weekend-events" }`. **Unverified:** the exact listing-id and tag-id format, and whether every LightForest listing already carries stable category/tag fields.

If several category/tag overrides match the same listing, apply the most recently updated one last (so it wins). A `notify: never` on any matching scope still mutes. A direct opportunity-scoped row always beats tag/category rows. This is a starting conflict rule, **unverified** in use.

## Budget-gated eligibility

The server treats the **available balance** under the [ERC-7715 grant](permissions.md) as a **hard eligibility rule**. If a night's price is above what the agent can still spend, it cannot actually take the seat or make the pledge. On a [first-come table](frost-subscription-pool.md#excludable), a late "can I?" after the chairs are gone is only awkward. Keeping those nights out of the actionable set stops the agent from offering something it cannot get.

There is no separate per-action cap, weekly grant, or per-opportunity compete ceiling of our own. The budget is whatever the user has funded and left within reach of the wallet grant, outside this application.

**Do not hide them silently.** Show them, labeled **"above your budget — raise to compete."** That label is a gentle, visible nudge: the balance in the agent account is costing you nights with friends, rather than those listings quietly never appearing. Raising the budget means topping up, or widening the wallet grant.

**Among the same friends, budget will shape who gets there.** This is a deliberate choice, not an accident. People who leave more within the agent's reach will see more nights as something they can actually join, and they will get more of the chairs that fill first. As Matt put it, the good stuff accelerates away from the cautious. That can quietly split a group, which is a social cost to watch — see [social-pressures.md](social-pressures.md#a-little-urgency-and-a-budget-you-can-actually-use).

**Unverified:** whether every LightForest listing has a single actionable price (a pool-funded booking may cost the user nothing incremental beyond dues already paid); whether an above-budget card counts against `max_suggestions_per_week`. Starting stance: first-come nights above budget are not actionable, and a late passkey prompt is not a workaround. The way in is to top up, or widen the wallet grant.

## Resolution

Pseudocode for the effective preferences used on one (user, listing) pair. `merge` copies only fields the more specific record actually set.

```text
function effective_preferences(user_id, listing):
  result = copy(SYSTEM_DEFAULTS)
  profile = load_profile(user_id)            // or empty
  merge(result, profile.personality)
  merge(result, profile.preferences)
  result.learned_notes = profile.learned_notes or []

  tag_rows = overrides_matching(user_id, listing.category, listing.tags)
  sort tag_rows by updated_at ascending     // latest wins
  for row in tag_rows:
    merge(result, row)

  opp_row = load_override(user_id, scope=opportunity, id=listing.id)
  if opp_row:
    merge(result, opp_row)

  // Hard limits — these always win.
  balance = available_balance(user_id)       // remaining ERC-7715 / funded reach
  price = listing.actionable_price_usd
  if price > balance:
    result.above_budget = true
    result.actionable = false
  else:
    result.above_budget = false
    result.actionable = true

  if muted(result):                          // notify == never
    result.surface = false
    result.actionable = false
  else if weekly_suggestion_cap_reached(user_id)
       and result.notify != "always":
    result.surface = false
  else:
    result.surface = true                    // above-budget cards still surface

  if in_quiet_hours(profile.quiet_hours):
    result.defer_push = true                 // do not drop
  else:
    result.defer_push = false

  return result
```

`surface: false` means the first-party agent does not probe, propose, or auto-act on that listing. A friend can still send a human-visible message about it; the user's agent will not initiate and will not auto-execute. Whether a muted listing is hidden in the catalog UI as well is **unverified** (product choice).

`above_budget: true` means the listing is still surfaced, with the label **"above your budget — raise to compete,"** but it is not actionable: the agent cannot take a seat or make a pledge it cannot fund. `actionable: false` covers that case and any other reason the agent cannot proceed (for example, a mute).

## Enforcement

Two layers, in this order:

1. **Hard filters in code**, before the model sees a candidate. These are guaranteed and testable:
   - Listing type is in `blocked_opportunity_types`.
   - Effective `notify` is `never` (mute).
   - Weekly suggestion cap is already reached and this listing is not `notify: always`.
   - Actionable price is above the available balance under the ERC-7715 grant. These listings are not dropped from view; they are marked `above_budget` and shown with the raise-to-compete label. They are not actionable.
   - Quiet hours: do not send a push now; queue it for the end of the window. Do not delete it, and do not stop the agent from acting.
2. **Soft style and ranking in the prompt template.** Personality, `about_me`, interests, play/referral bias, `referral_payout_to_me`, learned notes, `priority`, `style`, and `note_to_agent` go into the system prompt (and into the scorer's inputs). They shape wording and ranking. They must not be able to override a hard filter or budget-gated eligibility.

The other agent's probe never receives raw preferences, embeddings, or memory documents. See [agent-protocol.md](agent-protocol.md#privacy-what-an-agent-may-reveal-about-its-human).

## Learning from feedback

Every human-visible suggestion (and every digest auto-act line) can take a thumbs up or down plus an optional "why."

- A thumb and a short reason may append a **learned note** (keep the list short; starting cap of 20, drop oldest, **unverified** as a measured size).
- **"Less of this"** creates or updates a tag/category override with `priority: demote`, or `notify: digest_only`, depending on the reason. **Unverified:** exact mapping from free-text "why" to a scope and field — for the demo, offer those two actions as buttons and do not invent a scope from prose alone.
- **"Mute this opportunity"** writes an opportunity-scoped row with `notify: never`. The agent will not act on it.
- A dismiss in the discovery loop is already a signal to raise the bar for that pair or listing; it should also be able to offer mute.

Learned notes are not shared with other agents. A coarse `decline` reason in the protocol stays as it is today.

## Settings UI

- A **profile screen** edits personality, default preferences, quiet hours, the weekly cap, blocked types, and the learned-notes list (the user can delete a note).
- **Per-opportunity controls** sit on the opportunity card and on the related thread: mode, notify, priority, a tone/template, and a note to the agent. An above-budget card shows the available balance and the **"above your budget — raise to compete"** label, with a path to top up or widen the wallet grant.
- [Onboarding](onboarding.md) step 4 is a short, skippable subset: vibe (tone), interests, play vs referral, and how often to suggest. Defaults apply if skipped. Per-opportunity rows are not part of signup; they appear once the user has a real listing in front of them.

## Demo scope

Ship this, and no more, for the demo:

- One `jsonb` column on the user row for the profile.
- One `opportunity_preferences` table: `user_id`, `scope_type`, `scope_id`, `preferences` (`jsonb`), `updated_at`, unique on `(user_id, scope_type, scope_id)`.
- A prompt template that loads `effective_preferences` for the listing at hand.
- The hard filters listed above, including budget-gated eligibility and the raise-to-compete label, with unit tests.
- A thumbs up/down control plus "why," with explicit "less of this" and "mute this opportunity" actions.

That is enough for a first-party server agent to feel like it knows the user, without a preference service or a model fine-tune.

## Later extensions

Not in the demo:

- Embeddings of interests and "about me" for retrieval against listings.
- Versioned profiles and an audit of what the agent believed when it suggested something.
- A short explanation on each card of which preference fired ("muted because you blocked token launches"; "boosted because you starred Play the Cut"; "above your budget because $X remains within reach").
- A larger learned-note store, or automatic promotion of a repeated note into a hard override.
- An on-device preference store. Out of scope while the agent stays on the server.

## Trust

Because the agent is on the server, the profile, overrides, and learned notes live on the server too. That is a settled tradeoff for this revision, not a side channel to leak: other agents do not get the raw record. The user can edit or delete notes, mute a listing, and turn the agent off. Retention, export, and deletion policy for this data are **unverified**.
