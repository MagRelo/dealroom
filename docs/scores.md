# Scores

The gateway keeps human feedback in one table, `dr_scores`. The table is generic on purpose. It collects each tap in a shape that stays useful later: a number, the words that came with it, and a pointer to what was judged. The gateway does not turn those rows into a policy, and it does not hand them to a scoring vendor. See [supervision.md](supervision.md).

A score today is a tap on an exec summary, or on one action in it. The same rows are what a later reader needs in order to ask which work the human thought was worth it, what they said, and which thing they were looking at. The columns are those parts, and nothing past them.

## The row

One tap is one row. A second score for the same target inserts another row. A change of mind stays in the table. The app role can insert and select. It cannot update or delete.

| Column | What it holds |
| --- | --- |
| `reviewer_id` | The member who scored. |
| `score` | `-1`, `0`, or `1`. The judgment is the number. A label — bad, neutral, good — is derived when the row is read, so those words can change without rewriting stored rows. |
| `target_type`, `target_id` | What was scored, as a pair. `summary` carries the id the caller supplied, an opaque string the gateway does not resolve. `action` carries `signer:room:signerSeq`, the pointer the log already gives an envelope. A later kind of target is another type and another id, in these two columns. |
| `words` | The human's feedback, stored with the score, at most 2000 characters, the same cap as message text. Empty when the tap had no words. |
| `signer`, `room`, `signer_seq` | The action citation, kept beside `target_id` so a per-signer rollup does not have to parse the pointer. Empty on a summary score. |
| `external_ref` | Empty. A later adapter can store another system's id for this same row. The row stays the source of truth either way. |
| `created_at` | When the tap was stored. |

The row points at the log. It stores the citation and the words, and leaves the summary and the envelope where they already are. `signerSeq` is unique per signer and room, so the action pointer carries all three.

## What a later reader can do with it

The shape is enough for the read this build has, and for readers that are not built yet.

- **The demonstration.** `GET /scores/summary` aggregates the numbers: a total, an average, and counts of `-1`, `0`, and `1`, grouped by UTC day and target type, and by signer for action scores. That is how the test grades itself — did the agent create value, and was supervision cheap. The aggregates carry no words. Any authenticated caller can read them, including an agent, and they cover every group the gateway serves. Whether to scope them per group is an [open question](open-questions.md#3-who-can-read-the-score-aggregates). See [api](../spec/api.md#get-scoressummary).
- **The words.** The phone still sends the words to the agent, which writes them into its own memory. The table keeps a copy, so the feedback survives that path. This build has no row listing. The words are stored, and a later read can return them.
- **Another system.** `external_ref` is the slot for a vendor's id. Writing it does not move the source of truth off this table. Leaving it empty does not block collection. There is no vendor client and no second store.

`POST /scores` is the owner's session. The value is `-1`, `0`, or `1`. A score cites a summary or one action. The gateway does not check the citation against the log. See [api](../spec/api.md#post-scores).

## What a score is for

The score is the demonstration's count, kept with the words that explain it. It does not authorize, block, delay, or unwind anything already posted or signed. The gateway does not read the table when it authorizes a call, delivers an envelope, or submits the strict send. Revoke remains the only gate. See [supervision.md](supervision.md) and [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).
