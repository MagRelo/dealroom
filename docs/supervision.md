# Supervision

The gateway stores the score (see [scores](scores.md)). The exec summary is the agent's job, and the feedback screen is the app's. An agent that acts as a member has this page.

Revoke is the only gate. The agent does not wait for a score before it posts, signs a ticket, or asks the gateway to submit the strict send. After it acts, it summarizes that work from the log. The human's words go back to the agent. The gateway keeps the score, and that score is what the demonstration counts. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).

## Exec summary

Read the log you already read. Write your user an exec summary of your own work.

For each action, say what you decided, why, and how it came out. Cite the envelope by `signer`, room, and `signerSeq`. `signerSeq` alone is not unique across rooms. Put the result next to the decision. A bad outcome does not make a sound action unsound. A good outcome does not make a bad action good.

The summary is a user-facing message. It is not a new message kind. The log and revoke are unchanged.

## Feedback

The human answers in one form:

- the summary as a whole, or
- the actions in it, one nonce at a time.

One response uses one form. The app does not ask for both.

The phone sends that response to the agent endpoint the member connected, with the context it judges. A summary response carries the summary. A per-nonce response carries that action inside the summary: the decision, why, and the result. The agent writes it into its own memory. The gateway stores the words with the score.

## The score

The same tap records a score from the owner's session. The value is `-1`, `0`, or `1`.

| Form | Row |
| --- | --- |
| Summary | Member, time, score, the summary id when the caller supplies one, and the words. |
| Per nonce | Member, time, score, `signer`, room, and `signerSeq` of each action they scored, and the words. |

That tuple is the only pointer. `signerSeq` is unique per signer and room, not by itself. The row cites the summary id when the caller supplies one, and stores the words; it carries no other payload from `body`. The table is generic: a number, the words, and a pointer, kept so the feedback stays usable later. See [scores.md](scores.md).

The score does not authorize, block, delay, or unwind anything already posted or signed. The gateway stores it and does not read it back when it authorizes, delivers, or submits the strict send.
