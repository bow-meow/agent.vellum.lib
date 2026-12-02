# The miss ledger

Read before recording a miss, at close-out, and before setting a `step` on a finding. The ledger
records every bug found after ticket-quest called a stage done, so a kind of miss that repeats
becomes a fix to this skill, and the fix is measured. It lives in `C:\repos\ticket-work\_ledger\`
(`misses.jsonl`, `actions.jsonl`), local disk only: rows hold claims about code, so they are never
committed or sent anywhere.

## Commands

Paths relative to the skill's directory; every command takes `--root <dir>` (default
`C:\repos\ticket-work`) and ends with a JSON summary line.

```
node scripts/ledger.mjs version                                  the skillCommit for HANDOVER.md's first line
node scripts/ledger.mjs add <row.json>                           one row or an array; ts and skillCommit filled in
node scripts/ledger.mjs import-review <ticketDir> --source <s>   a saved review's findings; re-running adds only changes
node scripts/ledger.mjs report [--ticket <KEY>] [--since <iso>] [--json]
node scripts/ledger.mjs action add <action.json>                 { step, category, kind, commit, note }
node scripts/ledger.mjs action settle <id> <worked|no-effect|worse> "<before → now rates>"
```

Exit `1` names the bad field; `add`, `import-review` and `action` then wrote nothing.

`HANDOVER.md`'s first line is `ticket-quest: <commit>`, the version that did the original work, and
rows take their `skillCommit` from it. A build-on that runs a different version adds its own as a
second `ticket-quest: <commit>` line directly under the first, never on the same line.

## A row

`ticket`, `source`, `ref` (what identifies the miss: a finding's `<reviewedAt>#<id>`, a PR comment
id, a Jira key), `severity`, `category` (amag-pr-review's dimension names, e.g. `correctness`,
`failure-paths`, `ticket-fit`; anything else gets a short kebab-case word), `path`, `summary` (one
line), `outcome`, `reason` (checkable: a `path:line`, a test with its count, a run id, a command),
`step`, `stepWhy` (one line). The last row per `ticket|source|ref` wins, so record a changed outcome
by adding the row again.

- **source** — who found it. *Escaped* the gate: `user-review` (a review the user ran after
  close-out), `human-pr` (a reviewer on the PR), `qa` (a reopened ticket or a linked bug).
  *Caught* before it: `judge-r1`, `fix-review`, `judge-final`, `gate`, `self` (your own verification
  found a gap an engineer's report claimed closed).
- **outcome** — `fixed`, `deferred` or `open` count as misses; `dismissed` and `waived` count as
  noise.

## Steps: which step should have caught it

Pick the earliest step whose job it was. `unknown` only when none clearly was; an unknown row never
drives an action.

| step | It was this step's job to | Example from real reviews |
|---|---|---|
| `scope` | list every requirement, check and expected result in the ticket and what it links | "Skip readers already on the requested version" had no code (SYM-10776) |
| `baseline` | record what the code does today on every path the change touches | a cached profile only refreshed on its own save (SYM-10048) |
| `impact` | name each caller, wait, contract and shared user of the changed unit | a new 60 s receive timeout expiring commands while Support is blocked (SYM-10359) |
| `test-plan` | mark the behaviour a risk and name its test | the fix's own wiring had no test (SYM-10306) |
| `regression` | add or update the `Source\Symmetry.TAS\` test asserting the ticket's behaviour | |
| `engineer` | build the task as specified, with the tests the plan named | a test asserting every field's key when the code returns the first (SYM-10594) |
| `verify` | check the engineer's claims: diff, build, tests, `git status` | a local dev-pack version pin left in the diff |
| `judge` | catch it in the review loop | a finding a later round raised in code round 1 read |
| `gate` | refuse to close on it | |

## When to add rows

- **QA** (step 2, build-on): Jira shows the ticket reopened or a bug linked to it → one `qa` row per
  defect, before anything else.
- **Self** (step 5): your verification finds a gap the engineer's report said was closed → one
  `self` row, with the step that let it through.
- **Reviews**: after a review of the worktree, set `step` and `stepWhy` on each finding in
  `review-findings.json`, then `import-review` with the review's source.
- **From amag-pr-respond** (it finds this skill's directory as `TQ`):
  - *local mode*, once the findings' states are saved: `step` and `stepWhy` on each handled finding,
    then `import-review <ticketDir> --source user-review`;
  - *PR mode*, only when the PR's source branch is `<prefix>/<TICKET>_<slug>` and
    `C:\repos\ticket-work\<TICKET>` exists, after the replies are posted: for each *fix* or
    *push-back* thread, one `human-pr` row through `add`, with `ticket` that `<TICKET>`, `ref` the
    root comment id, `outcome` `fixed` or `dismissed`, `reason` the reply's first sentence, and
    `step`/`stepWhy` from the table above.

  ticket-quest not installed → amag-pr-respond says so in its summary and goes on.

## Retro (step 8)

1. `report --ticket <KEY>`: copy its ticket block into the close-out report.
2. For each class under **Due for an action** (one step and category with 3 or more misses across 2
   or more tickets since its last action), propose one action and let the user pick:
   - `scenario`: a ticket-quest test scenario for the miss, per `tests/README.md` "Adding a scenario
     from a real miss";
   - `gate-rule`: a check the closing gate makes;
   - `static-rule`: an Opengrep rule in amag-pr-review's `rules/`;
   - `waiver`: the user confirms the finding is intended, and it is recorded once.
3. Once the chosen change has landed, `action add` with its commit.
4. For each action without a verdict whose `ticketsAfter` is 3 or more, compare
   `ratePerTicketBefore` with `ratePerTicketAfter` and `action settle`: `worked` when the rate fell by
   a third or more, `worse` when it rose, else `no-effect`.
