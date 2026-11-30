> **Archived — not the current design.** Kept as prior art. See [prior-art/README.md](README.md) for why it was archived and [the main README](../README.md) for the current design.

# Preferences and personality

The first-party agent is fully **server-side** (an on-device agent was considered and declined for now). Each user still needs a personality and preferences that the agent respects, including how they want to handle a particular [recurring opportunity](opportunity-discovery.md) — auto-renew or re-confirm, a pick style for a fantasy league, a mute.

This is a lightweight design for the demo that must actually exist: a profile record, per-opportunity overrides, hard filters in code, and a prompt template. It is a design proposal, not an implementation. Anything not specified here, or not confirmed against a live opportunity record or an external service, is marked **unverified**.

## Two layers

1. **User profile** — defaults for this person. One JSON row per user (a `jsonb` column in Postgres is enough for the demo).
2. **Per-opportunity preferences** — overrides for how this person handles a given subscription (a fantasy league, a weekly night), or a category/tag of them. Keyed by user id plus a scope (an opportunity id, or a category/tag).

Resolution order, most specific first:

**per-opportunity → category/tag → user profile → system defaults**

Hard limits always apply after that merge, and they cannot be loosened by a preference:

- [The available balance](permissions.md) under the ERC-7715 grant. There is no separate in-app cap, contract allowlist, or "ask me every time" spending mode. To stay in a cycle whose fee is above budget, the user tops up, or widens the wallet grant.
- [Budget-gated eligibility](#budget-gated-eligibility). If a cycle fee is above the available balance, that cycle is not actionable. It is still shown, labeled, not hidden.
- The weekly suggestion cap, **unless** that opportunity is set to `notify: always`.
- Quiet hours: pushes are **deferred, not dropped**, including for `notify: always`. They do not stop cycle work. Digest items and background reminders may continue.

## User profile

Three groups of fields:

- **Personality** — tone, verbosity, emoji on or off, and a short free-text "about me" in the user's own words.
- **Preferences** — interest tags, a default pick style, a default renewal (`auto` or `reconfirm`), max suggestions per week, quiet hours, and blocked opportunity types.
- **Learned notes** — a short list of facts the agent records from feedback, such as "likes a safer lineup" or "sits out Thursday night games." Notes are hints for the prompt, not hard filters, until the user (or a "mute this opportunity" action) turns them into an override.

### Example

```json
{
  "version": 1,
  "personality": {
    "tone": "warm",
    "verbosity": "short",
    "emoji": false,
    "about_me": "Sunday fantasy with the same friends. Prefer a safer lineup."
  },
  "preferences": {
    "interests": ["fantasy-football", "weekend-events"],
    "pick_style": "safe",
    "renewal": "auto",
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
      "note": "likes a safer lineup",
      "source": "feedback",
      "at": "2026-11-13T12:00:00-05:00"
    },
    {
      "note": "sits out Thursday night games",
      "source": "feedback",
      "at": "2026-11-13T12:04:00-05:00"
    }
  ]
}
```

Starting system defaults (untested numbers, aligned with the interrupt policy): `tone` informal, `verbosity` short, `emoji` off, empty `about_me`, `pick_style` `balanced`, `renewal` `auto`, `max_suggestions_per_week` 5, no quiet hours, no blocked types, no learned notes.

`pick_style` is a hint for suggested lineups and similar cycle choices: `safe`, `balanced`, or `upside`, plus whatever the notes say. `renewal` is `auto` (stay in the next cycle if you were in this one) or `reconfirm` (ask each cycle). A per-opportunity override can set either more specifically.

**Unverified:** the interest-tag and opportunity-type vocabulary, until opportunity records are stable. Quiet-hours timezone handling if the user's zone is missing or disagrees with the device zone.

## Per-opportunity preferences

An override is keyed by `user_id` and a **scope**:

- `opportunity` — one group subscription id.
- `category` or `tag` — a type or tag (optional). Used when the user says "less of this kind of thing" rather than naming one opportunity.

Fields:

| Field | Values | Meaning |
| --- | --- | --- |
| `renewal` | `auto` / `reconfirm` | Stay in the next cycle, or ask each time |
| `pick_style` | `safe` / `balanced` / `upside`, optional locks or avoids | How to suggest a lineup or other cycle picks |
| `notify` | `always` / `digest_only` / `never` | Interrupt policy for this scope. `never` is mute |
| `style` | optional tone and/or message template | Overrides profile personality for this scope |
| `priority` | `boost` / `default` / `demote` | Ranking nudge, if several opportunities are due |
| `note_to_agent` | free text | A standing instruction, e.g. "never start a player on bye" |

### Example

```json
{
  "version": 1,
  "user_id": "user_123",
  "scope": { "type": "opportunity", "id": "lf:group:sunday-fantasy:2026" },
  "renewal": "auto",
  "pick_style": "safe",
  "notify": "always",
  "style": {
    "tone": "casual",
    "template": null
  },
  "priority": "boost",
  "note_to_agent": "Never start a player on bye. Lock my QB unless I say otherwise.",
  "updated_at": "2026-11-13T12:10:00-05:00"
}
```

A tag-scoped override is the same object with `"scope": { "type": "tag", "id": "fantasy-football" }`. **Unverified:** the exact opportunity-id and tag-id format, and whether every group subscription already carries stable category/tag fields.

If several category/tag overrides match the same listing, apply the most recently updated one last (so it wins). A `notify: never` on any matching scope still mutes. A direct opportunity-scoped row always beats tag/category rows. This is a starting conflict rule, **unverified** in use.

## Budget-gated eligibility

The server treats the **available balance** under the [ERC-7715 grant](permissions.md) as a **hard eligibility rule**. If a cycle fee is above what the agent can still spend, it cannot join or pay on the user's behalf. A late "can I still get in?" after a deadline is only awkward. Keeping those cycles out of the actionable set stops the agent from offering something it cannot get.

There is no separate per-action cap, weekly grant, or per-opportunity compete ceiling of our own. The budget is whatever the user has funded and left within reach of the wallet grant, outside this application.

**Do not hide them silently.** Show them, labeled **"above your budget — top up to stay in."** That label is a gentle, visible nudge: the balance is costing you a week with friends, rather than the cycle quietly never appearing. Raising the budget means topping up, or widening the wallet grant.

**Among the same friends, budget will shape who stays in.** This is a deliberate choice, not an accident. People who leave more within the agent's reach will make more deadlines, and they will be the names the group keeps seeing as "in" and "paid." As Matt put it, the good stuff accelerates away from the cautious. That can quietly split a group, which is a social cost to watch — see [social-pressures.md](social-pressures.md#a-little-urgency-and-a-budget-you-can-actually-use).

**Unverified:** whether every opportunity has a single actionable fee (a season already paid may cost nothing incremental this week); whether an above-budget card counts against `max_suggestions_per_week`. Starting stance: a cycle above budget is not actionable, and a late passkey prompt is not a workaround. The way in is to top up, or widen the wallet grant.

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

`surface: false` means the first-party agent does not nudge, pay, or suggest picks for that opportunity. A friend can still mention it in the group chat; this user's agent will not act. Whether a muted opportunity is hidden in the UI as well is **unverified** (product choice).

`above_budget: true` means the cycle is still surfaced, with the label **"above your budget — top up to stay in,"** but it is not actionable: the agent cannot pay a fee it cannot fund. `actionable: false` covers that case and any other reason the agent cannot proceed (for example, a mute). A reminder with a deep link is still allowed.

## Enforcement

Two layers, in this order:

1. **Hard filters in code**, before the model sees a candidate. These are guaranteed and testable:
   - Opportunity type is in `blocked_opportunity_types`.
   - Effective `notify` is `never` (mute).
   - Weekly suggestion cap is already reached and this opportunity is not `notify: always`.
   - A cycle fee is above the available balance under the ERC-7715 grant. These cycles are not dropped from view; they are marked `above_budget` and shown with the top-up-to-stay-in label. They are not actionable (a remind-and-deep-link is still allowed).
   - Quiet hours: do not send a push now; queue it for the end of the window. Do not delete it, and do not stop cycle work.
2. **Soft style in the prompt template.** Personality, `about_me`, interests, `pick_style`, `renewal`, learned notes, `priority`, `style`, and `note_to_agent` go into the system prompt. They shape wording and suggested picks. They must not be able to override a hard filter or budget-gated eligibility.

Raw preferences, embeddings, or memory documents are not posted into the group and are not shared with anyone else's agent. See [agent-protocol.md](agent-protocol.md).

## Learning from feedback

Every human-visible nudge or pick suggestion (and every digest line) can take a thumbs up or down plus an optional "why."

- A thumb and a short reason may append a **learned note** (keep the list short; starting cap of 20, drop oldest, **unverified** as a measured size).
- **"Less of this"** creates or updates a tag/category override with `priority: demote`, or `notify: digest_only`, depending on the reason. **Unverified:** exact mapping from free-text "why" to a scope and field — for the demo, offer those two actions as buttons and do not invent a scope from prose alone.
- **"Mute this opportunity"** writes an opportunity-scoped row with `notify: never`. The agent will not act on it.
- Dismissing a weekly nudge is a signal to ease off; it should also be able to offer mute, or a switch from auto-renew to re-confirm.

Learned notes stay with this user. They are not posted to the group.

## Settings UI

- A **profile screen** edits personality, default pick style and renewal, quiet hours, the weekly cap, blocked types, and the learned-notes list (the user can delete a note).
- **Per-opportunity controls** sit on the opportunity card and on the related thread: renewal, pick style, notify, priority, a tone/template, and a note to the agent. An above-budget card shows the available balance and the **"above your budget — top up to stay in"** label, with a path to top up or widen the wallet grant.
- [Onboarding](onboarding.md) step 4 is a short, skippable subset: vibe (tone), interests, and how often to suggest. Defaults apply if skipped. Per-opportunity rows are not part of signup; they appear once the user has a real subscription in front of them, including pick style for a fantasy league.

## Demo scope

Ship this, and no more, for the demo:

- One `jsonb` column on the user row for the profile.
- One `opportunity_preferences` table: `user_id`, `scope_type`, `scope_id`, `preferences` (`jsonb`), `updated_at`, unique on `(user_id, scope_type, scope_id)`.
- A prompt template that loads `effective_preferences` for the opportunity at hand, including pick style.
- The hard filters listed above, including budget-gated eligibility and the top-up-to-stay-in label, with unit tests.
- A thumbs up/down control plus "why," with explicit "less of this" and "mute this opportunity" actions.

That is enough for a first-party server agent to feel like it knows the user, without a preference service or a model fine-tune.

## Later extensions

Not in the demo:

- Embeddings of interests and "about me" for retrieval against listings.
- Versioned profiles and an audit of what the agent believed when it suggested something.
- A short explanation on each card of which preference fired ("muted because you sat this league out"; "safer lineup because of your pick style"; "above your budget because $X remains within reach").
- A larger learned-note store, or automatic promotion of a repeated note into a hard override.
- An on-device preference store. Out of scope while the agent stays on the server.

## Trust

Because the agent is on the server, the profile, overrides, and learned notes live on the server too. That is a settled tradeoff for this revision, not a side channel to leak: other agents do not get the raw record. The user can edit or delete notes, mute an opportunity, and turn the agent off. Retention, export, and deletion policy for this data are **unverified**.
