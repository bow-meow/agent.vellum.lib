# close-check.mjs

Read before writing a ticket's `HANDOVER.md`, before the first engineer task, and at the completion
gate. The script decides what the orchestrator would otherwise tick off itself. A refusal is fixed at
its cause: the requirement built, the test run and counted, the finding decided. Never edit the line,
the check or its rules so it passes.

```
node scripts/close-check.mjs plan  <ticketDir>                           before the first engineer task
node scripts/close-check.mjs close <ticketDir> --base <repoDir>=<base>...  first item of the completion gate
```

`close` needs one `--base` per worktree in the ticket dir (the base confirmed in step 1), a parked or
spare worktree included: move one out of the ticket dir if it is not part of the change. Both take
`--root <dir>` (default `C:\repos\ticket-work`). Exit `0`
pass; `1` refused, each refusal printed as `REFUSED <check>: ...`; `2` bad arguments or a file it
can't read. `close` also records each refusal as a `gate` row in the [miss ledger](ledger.md), and
closes it as `fixed` once it passes; `--no-ledger` skips that for a dry run.

## HANDOVER.md

First line `ticket-quest: <commit>` (see [ledger.md](ledger.md)), then `# <TICKET> — <title>`, then
these headings in order: `Goal and repos` · `Requirements` · `Baseline and impact` · `Test plan` ·
`Changed and verified` · `Left and next step` · `Regression tests` · `Tools`.

- **Requirements**: one line per acceptance criterion, expected result, check, question or untested
  case from the ticket, its comments and what it links (the open items), in one of three forms:

  ```
  - [ ] Toast names each failed reader
  - [x] Skip readers already on the requested version (evidence: PlanReaderUpgradeTests.SkipsCurrent, 4 passed of 4)
  - [~] Confirm on a real panel (dropped: needs ESG-2800, tracked in SYM-10779)
  ```

  Evidence names something checkable: a `` `command` ``, a `file.ext:line`, a run id, a count
  (`N of M`, `N/M`, `N passed`) or a commit.
- **Test plan**: `- risk: <behaviour> — <reason>` (the reason names a `file.ext:line` the change
  touches that could break it), `- no risk: <behaviour> — <reason>`, and exactly
  one `- regression: <path> — <what it asserts>`. A state machine adds
  `- state: <machine>: <states and transitions>` and its [properties](properties.md):
  `- property (<invariant|precondition|postcondition|liveness>, <exhaustive|bounded|sampled>): <sentence> — <test>; proof: proofs\<name>.txt`.
- **Changed and verified**: one test claim per line; a line saying tests passed carries its count
  (`N of M`, `N/M`, `N passed`) or the run's id, and the count is not zero.
- **Regression tests**: `path | covers | command line` rows, each with its passing and proof run
  ids (a unit or integration row: its count), or `not run: <why>`. `queued` is not a state to
  close on.
- **Tools**: `path | what it does | command line`, at the script's final path, e.g.
  `<root>\_tools\net\Send-Traffic.ps1 | sends requests at a set rate | Send-Traffic.ps1 -Rate 50`.

## What close refuses

| Check | Refused |
|---|---|
| plan | a missing or empty Requirements, Baseline and impact or Test plan; a line under Requirements or Test plan in no known form |
| requirement | `[ ]`; `[x]` without checkable evidence; `[~]` without a reason |
| test-count | a test pass with no count or run id, or over zero tests |
| regression | a row with no run id, no non-zero count and no `not run: <why>` |
| property | a `state:` line with no property; a property whose proof file is missing, empty, or not under the ticket's `proofs\` |
| finding | in `review-findings.json` and round 1's `review-findings.prev.json` (items `prev:<id>`): `open`; `waived` without naming `waivers.json`; a resolution naming nothing checkable (a `fixed` finding with a recorded fix passes); `deferred` without its cost, or of a blocker (`blocking` or `High`); a user decision (`User decision`, `User:`, `Dismissed by the user`) with no `DECISIONS.md` row holding the finding's id and the user's quoted words. No file: nothing checked, and the output says so |
| leftover | in each worktree's diff against its base, committed, uncommitted or untracked: a rule in [leftovers.json](leftovers.json) (a justfile, a repro or seed script, a dev-pack version, a debug marker) |

A leftover a waiver in `C:\repos\ticket-work\_ledger\waivers.json` marks `localOnly` for that repo is
printed as `LOCAL ONLY, never commit` instead: report it, leave it in the tree, never revert or
commit it. Add a waiver only after the user confirms one, with their words as its `reason`:
`{ "repo", "pattern", "reason", "confirmed", "localOnly" }`.
