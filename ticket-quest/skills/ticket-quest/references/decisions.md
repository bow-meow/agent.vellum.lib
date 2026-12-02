# DECISIONS.md and tagged claims

Read when you first make a call someone could reasonably have made differently on a ticket, and
again at close-out.

## DECISIONS.md

In the ticket dir beside `HANDOVER.md`, never committed, append only: a line once written is never
edited or removed. `HANDOVER.md` is the snapshot; this is the history git does not keep for an
uncommitted ticket. One row per decision someone could have made differently: routing a change as
routine, dismissing or deferring a finding, skipping or removing a test, declining a request in the
ticket or its comments, a default taken without asking, a user decision (with their words quoted).

```
| time | step | decision | why | evidence | result |
|---|---|---|---|---|---|
| 2026-12-02 14:10 | 3 | routed routine | one planner method, no contract or shared code | inferred. impact list: ReaderUpgradePlanner only | engineer task 1 |
| 2026-12-02 15:02 | 5 | dismissed f2 (no test for an empty reader list) | the caller returns early on empty | measured. UpgradeController.cs:88 | closed |
```

Evidence starts with exactly one tag:

- `measured.` you ran or read it this session: a command's output, a count, a `path:line` you
  opened or were shown.
- `inferred.` follows from what you measured, but you did not check it directly.
- `guess.` neither; say what would settle it.

`result` is what the decision led to, filled in when known.

## Claims in the close-out

The chat close-out is a short block per ticket: the answer first (done, parked, or what blocks
it), then at most three points, then the path of its `HANDOVER.md` for everything else. Every claim in it carries its tag word,
measured ones too:

```
SYM-1234: done, ready for your review.
- measured: PlanReaderUpgradeTests 4 of 4 pass; the rig upgraded two readers and skipped a third.
- inferred: the OSDP path is untouched (no change under Osdp\); not verified: the cloud schedule.
- C:\repos\ticket-work\SYM-1234\HANDOVER.md has the rest; DECISIONS.md the calls made.
```

A measured claim is stated as fact, not hedged; inferred and guessed ones say so; anything not
checked is said to be not verified, never implied to work.
