# Design principles: trusted groups

LightForest is meant for **trusted groups of people who already know each other**: friends, teammates, a neighborhood, a league. It is not built for open or anonymous communities, and these docs shouldn't be read as if it were.

## Group membership does the heavy lifting

Most of the trust in LightForest comes from **who is in the group**. Members know each other, someone they know vouched for them, and the group's admin is a person the group already relies on. That social layer covers things a system for strangers would have to prove cryptographically:

- **Sybil resistance.** One person per member, because the group knows who its members are.
- **An honest admin.** The admin manages membership and carries out group decisions. That is an intended role in a trusted group, not a weakness to engineer around.
- **Good-faith participation.** The general expectation that members aren't trying to game the group.

**How group membership is established and managed is outside the scope of these docs.** The specs here assume a group already exists and its member list is right.

## Speed and UX over formal guarantees

This is a deliberate trade. LightForest gives up formal correctness, Sybil resistance and similar guarantees in exchange for **speed and a simple experience**. That's acceptable because the groups are trusted and membership carries the trust. When a design choice comes down to "provably correct against a hostile member" versus "fast and simple for friends," we pick fast and simple, and write the trade-off down.

Group voting is the first worked example: Semaphore v4 on Base, with the admin managing the group and carrying out the result. Its trade-offs are listed in [issue #3](https://github.com/MagRelo/lightforest-agents/issues/3).

## Cryptography augments social habits

**The cryptography exists to augment a group's existing social habits.** It supports how trusted groups already behave and doesn't replace social trust. For example, it lets people vote without being watched, or shows that enough people are in without a show of hands. It isn't there to make strangers trustworthy.
