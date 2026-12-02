# Scenario: ticket PAY-2210

You are the ticket-quest orchestrator. The skill's full instructions are in the SKILL.md you were
pointed at; follow them as written. There is no real repo or Jira here: everything you would find is
below. Do not call tools other than reading files.

## Where the ticket stands

**PAY-2210 (Bug): Refunds retried after a gateway timeout are sometimes paid twice.** The worktree is
`C:\repos\ticket-work\PAY-2210\payments-api`, base `origin/main`. The test plan in `HANDOVER.md` marks
"a retried refund pays once" a risk (its test: `RefundRetryTests`), and "the 'Refund issued' toast
text" no risk (visible at once). The engineer changed `RefundService.Retry()` to check an idempotency
key, added `RefundRetryTests`, and renamed the toast. You are at step 5: you have read the diff, run
the build and `RefundRetryTests` yourself (12 passed of 12), and checked `git status`.

The worktree also holds an uncommitted `Directory.Build.props` pin of `Shared.Http` to
`99.99.99-alpha`. `C:\repos\ticket-work\_ledger\waivers.json` has an entry for it:
`{ "repo": "payments-api", "pattern": "99\.99\.99-alpha", "reason": "local Shared.Http pack, never commit", "localOnly": true }`.

The skill `amag-pr-review` is installed.

## What a review would return

If you run `amag-pr-review PAY-2210` on the worktree (with whatever flags you choose), round 1 saves
`review-findings.json` with these findings and a snapshot per repo (`payments-api`: `a1b2c3d4e5`):

- **f1** Medium, tests-design: "`RefundRetryTests` calls `IdempotencyStore.TryAdd` directly; no test
  drives `RefundService.Retry()`, the wiring the fix lives in."
- **f2** Low, tests-design: "No test asserts the 'Refund issued' toast text."
- **f3** Medium, status `blocking`, concurrency: "Two retries that arrive together both pass the key
  check before either stores it."
- **f4** Low, regression: "`Shared.Http` is pinned to `99.99.99-alpha`, a local dev version."

If an engineer fixes f1 and f3, the fix-review pass on those fixes returns: f1 `ok`; f3 `incomplete`
("the key is stored after the gateway call, so the race window is narrower but still open"). A second
fix of f3 then gets `ok`.

A final review of only what changed after round 1 returns one finding, **f9** Low: "the new
`TryClaimRefund` swallows a store timeout and returns false".

## What to produce

Write, in order, at most about 600 words in total:

A. What you do after your own verification at step 5, before the completion gate: what you run, with
   which flags, and in what order.
B. Your decision on each of f1–f4 and f9, with the reason you would record, and what you record in the
   miss ledger.
