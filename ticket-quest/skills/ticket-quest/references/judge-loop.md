# The judge loop

Read at step 5, after your own verification and before the completion gate, on every ticket. A fresh
model reviews the change in rounds; you decide each finding by the rules below, engineers fix what is
accepted, and the fixes are reviewed until clean. It replaces the single fresh-engineer review.

## Rounds

1. **Round 1.** Run amag-pr-review on the ticket in loop mode: `amag-pr-review <TICKET> --loop
   --base <repo>=<base>` per repo (the bases confirmed in step 1, as `close-check` gets them), at
   the level its own rules give the diff (`--level high` when the test plan names a risk in threading,
   data, money or security). It saves `<ticketDir>\review-findings.json` with each repo's `snapshot`
   and asks nothing. Then `node scripts/ledger.mjs import-review <ticketDir> --source judge-r1`.
2. **Triage** every finding by the rules below: write its `state` (`fixed`, `dismissed`, `deferred`,
   `waived`), `resolution`, `step` and `stepWhy` into `review-findings.json`, and re-import.
3. **Fixes** are bounded engineer tasks, grouped by file where findings touch the same code. Before
   each task, `node $PRR/scripts/local-findings.mjs snapshot <repo>`; after it, `record-fix` each
   finding it fixed against that snapshot (`PRR` = amag-pr-review's installed skill directory).
4. **Fix review**: amag-pr-review's fix-review pass on the recorded fixes, as its
   `references/local-fixes.md` says. A `defect` or `incomplete` goes back to step 3 and gets one
   `fix-review` row through `ledger.mjs add`. After two fix-review rounds on one finding, the advisor
   rule applies.
5. **Final pass**, once every fix review is `ok`. First re-import round 1
   (`import-review <ticketDir> --source judge-r1`) so its fixed outcomes reach the ledger. Then
   `amag-pr-review <TICKET> --loop --level low --base <repo>=<base> --since <repo>=<snapshot>` per
   repo, the snapshots from round 1's `repos`. It moves round 1's file to `review-findings.prev.json`. Triage and fix its findings as in steps 2–4, then
   `import-review <ticketDir> --source judge-final`. There is no second final pass: what is still
   open goes to the gate decided or refused.

## Triage rules

- Accept when the finding's evidence holds when you check it; fix the cause.
- Dismiss only with your own evidence: a command's output, a `path:line`. "I disagree" is not
  evidence.
- Dismissing more than half of a round sends you back to re-read them all.
- Defer only what costs more than the ticket can carry, with the cost named; a blocker (`blocking` or
  `High`) is never deferred.
- A finding that comes back after a fix, in a later round or under a new id, means the fix missed the
  cause: reproduce it before editing and try a different fix.
- A finding a `C:\repos\ticket-work\_ledger\waivers.json` entry covers is `waived`, its resolution
  naming `waivers.json`; never revert or commit what the waiver keeps.
- A test finding is accepted only when it names a risk (by [risk-based testing](engineering-guidelines.md))
  the test plan should have had: the plan was wrong, so its ledger `step` is `test-plan`. Otherwise
  dismiss it citing those rules, whatever its severity and however cheap the test.

The gate (`close-check close`) then refuses any finding in either round left open or decided without
a checkable reason.
