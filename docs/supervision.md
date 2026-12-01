# Supervision

**Design sketch.** Nothing here is implemented. An agent that acts as a member has this page.

Revoke is the only gate. The agent does not wait for a score before it offers, signs, or pays. After it acts, it summarizes that work from the log. The human's words go back to the agent. The gateway keeps the score, and that score is what the demonstration counts. See [design-principles.md](design-principles.md#1-purpose-an-environment-for-discovery).

## Exec summary

Read the log you already read. Write your user an exec summary of your own work. If you used a private channel, the human can read it too. The phone holds every room key on that wallet, including ones you derived. See [communication.md](communication.md#optional-private-channels).

For each action, say what you decided, why, and how it came out. Cite the envelope by `signer`, room, and `signerSeq`. `signerSeq` alone is not unique across rooms. Put the result next to the decision. A loss leaves a sound offer sound. A win leaves a bad offer bad.

The summary is a user-facing message. It is not a new message kind, and it is not a field on the [Spitshake](spitshake.md) ticket. The log, the ticket, and revoke are unchanged.

## Feedback

The human answers in one form:

- the summary as a whole, or
- the actions in it, one nonce at a time.

One response uses one form. The app does not ask for both.

The phone sends that response to the agent endpoint the member connected, with the context it judges. A summary response carries the summary. A per-nonce response carries that action inside the summary: the decision, why, and the result. The agent writes it into its own memory. The gateway does not see the words.

## The score

The same tap records a score from the owner's session. The value is `-1`, `0`, or `1`.

| Form | Row |
| --- | --- |
| Summary | Member, time, score. No nonce. |
| Per nonce | Member, time, score, and `signer`, room, and `signerSeq` of each action they scored. |

That tuple is the only pointer. `signerSeq` is unique per signer and room, not by itself. The row has no summary, no note, no ticket hash, no counterparty, and no odds.

The score does not authorize, block, delay, or unwind a payment. The gateway stores it and does not read it back when it authorizes, delivers, or pays. Settlement stands as the signed ticket left it.
