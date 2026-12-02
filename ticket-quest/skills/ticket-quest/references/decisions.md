# DECISIONS.md and tagged claims

Read when you first make a call someone could reasonably have made differently on a ticket, and
again at close-out.

## DECISIONS.md

In the ticket dir beside `HANDOVER.md`, never committed, append only: a line once written is never
edited or removed. `HANDOVER.md` is the snapshot; this is the history git does not keep for an
uncommitted ticket. One row per decision someone could have made differently: routing a change as
routine, dismissing or deferring a finding, skipping or removing a test, declining a request in the
ticket or its comments, a default taken without asking, a user decision.

```
| time | step | decision | why | evidence | result |
|---|---|---|---|---|---|
| 2026-12-02 14:10 | 3 | routed routine | one planner method, no contract or shared code | inferred. impact list: ReaderUpgradePlanner only | engineer task 1 |
| 2026-12-02 15:02 | 5 | dismissed f2 (no test for an empty reader list) | the caller returns early on empty | measured. UpgradeController.cs:88 | closed |
| 2026-12-02 16:30 | 5 | f4 dismissed by the user | "the old label is what support quotes, keep it" | measured. user, in chat | dismissed |
```

- Evidence starts with exactly one tag. `measured.`: you ran or read it this session (a command's
  output, a count, a `path:line` you opened or were shown, a diff). `inferred.`: follows from what
  you measured, not checked directly. `guess.`: neither; say what would settle it.
- A user decision names the finding's id and holds the user's words in straight double quotes:
  `close-check close` reads exactly that.
- `result` is what the decision led to, if known when the row is written. A later outcome is a new
  row that names the earlier one ("16:40 · f3 deferral answered: fixed"), never an edit.

## The close-out in chat

A short block per ticket, every fact kept and the detail in `HANDOVER.md`: the answer first (done,
parked, or what blocks it), then at most three points. These always go in, beyond the three: each
`LOCAL ONLY` line close-check printed (the user must not commit it), and the retro's ledger block
with an action proposed for each due class. Every claim carries its tag, measured ones too:

```
SYM-1234: done, ready for your review.
- measured. PlanReaderUpgradeTests 4 of 4 pass; the rig upgraded two readers and skipped a third.
- measured. no change under Osdp\. Not verified: the cloud schedule.
- LOCAL ONLY, never commit: Directory.Build.props pins Sentinel.Sdk to 99.99.99-alpha.
- C:\repos\ticket-work\SYM-1234\HANDOVER.md has the rest; DECISIONS.md the calls made.
```

A measured claim is stated as fact, not hedged; inferred and guessed ones say so; anything not
checked is said to be not verified, never implied to work.
