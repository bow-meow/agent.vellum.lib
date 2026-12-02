# ticket-quest judge loop (phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Before the completion gate, ticket-quest runs amag-pr-review on the worktree, triages every finding by fixed rules, has engineers fix the accepted ones, re-reviews the fixes until clean, and runs one final incremental pass over everything changed since round 1, replacing step 5's fresh-engineer review.

**Architecture:** amag-pr-review's local mode gains `--loop` (no "which should I fix?" question; spend repairs proposal-only) and `--since <repo>=<sha>` (review only what changed since a snapshot); each saved review records a per-repo `snapshot`, and confirmed waivers reach the reviewers as user decisions. ticket-quest gets `references/judge-loop.md` (the rounds and the triage rules) and step 5 points at it; `close-check` also checks round 1's findings and accepts a finding waived by `waivers.json`.

**Tech Stack:** Node 22 ESM, `node:test`; Markdown skill files.

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, "Phase 2. The judge loop", with the user's decisions: round structure B; round 1 at the level amag-pr-review's rules give, the final pass at `low`; a test finding is accepted only when it names a risk the test plan should have had.

## Global Constraints

- Work in `C:\repos\agent.vellum.lib`; commit on `main`; push only in the last task.
- Run test files by path, never a directory. Generate suite prompts with a Node script (`win32.join`), never shell-interpolated paths; freeze `ticket-quest/skills` (both skills) for every suite run.
- Each SKILL.md change: linter clean of errors, body no larger than before the task (ticket-quest's is 26402 now), the ticket-quest suite passing after a new scenario fails on the old skill.
- `--loop` never commits to the plugin source: `spend.mjs commit` refuses with "loop mode: record the repair as a proposal".
- Rounds: round 1 full review → triage → engineer fixes, each recorded with `record-fix` → fix-review until every verdict is `ok` (two fix-review rounds on one finding, then the advisor) → one final pass at `low` with `--since` each repo's round-1 snapshot → triage and fix as before; no second final pass.
- Ledger sources: `judge-r1` (round 1's file), `fix-review` (each `defect`/`incomplete` verdict, through `add`), `judge-final` (the final pass's file).
- Triage rules, verbatim in `references/judge-loop.md`: accept when the finding's evidence holds when you check it; dismiss only with your own evidence; more than half dismissed → re-read them all; defer only with the cost named, never a blocker (`blocking` or `High`); a finding that returns after a fix means the fix missed the cause; a finding a `waivers.json` entry covers is `waived` with a resolution naming `waivers.json`; a test finding is accepted only when it names a risk the test plan should have had (ledger `step: test-plan`), otherwise dismissed citing the risk-based testing rules.

## Review Focus

- `--since` with a snapshot that is `HEAD` (a clean tree at round 1): the diff is only what changed after it (Task 2 test).
- An untracked file added before round 1 is still in the final pass's diff, because `stash create` leaves untracked files out of the snapshot: the final pass is over-scoped, never under-scoped (Task 2 test pins it).
- A waivers.json that is missing, or has none for the repo: the review runs with no waiver lines (Task 1 test).
- close-check on a ticket whose `review-findings.prev.json` is from an old review: its open findings are refused too, which is right for a ticket being closed (Task 4 test).
- A round-1 finding re-raised in the final pass under a new id: triage treats it as "a finding that returns" (judge-loop.md, covered by the scenario).

---

### Task 1: Snapshots and waivers in amag-pr-review's local findings

**Files:** modify `amag-pr-review/skills/amag-pr-review/scripts/local-findings.mjs`; test `scripts/test/local-findings.test.mjs`.

**Interfaces:**
- Produces: `repoState(name, path, dest)` also returns `snapshot` (`snapshot(path)`). `waiverLines(waivers: object[], repos: string[]): string[]` — one line per waiver whose `repo` is in `repos`: `` - <repo>: changes matching /<pattern>/ → User decision: <reason> (waivers.json, confirmed <confirmed>) ``. CLI `waivers <waivers.json> <repo>...` prints them; a missing file prints nothing.

- [ ] **Step 1: Failing tests** — `repoState` on a temp repo with an uncommitted edit returns a `snapshot` that `git cat-file -t` calls a commit and differs from HEAD; on a clean repo, `snapshot === head`. `waiverLines([{repo:'symmetryclassic', pattern:'99\\.99', reason:'local pack', confirmed:'2026-11-24'}, {repo:'other', ...}], ['symmetryclassic'])` returns exactly the one line. The CLI with a missing file exits 0 and prints nothing.
- [ ] **Step 2: Run** `node --test amag-pr-review/skills/amag-pr-review/scripts/test/local-findings.test.mjs` → the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → pass, and `pick.test.mjs` still passes.
- [ ] **Step 5: Commit** — `"amag-pr-review: local findings record a snapshot; waivers as user decisions"`.

### Task 2: `--loop` and `--since` in local mode

**Files:** modify `prepare.mjs`, `pick.mjs`, `spend.mjs`; tests `test/prepare.test.mjs`, `test/pick.test.mjs`, `test/spend.test.mjs`.

**Interfaces:**
- Produces:
  - `parseArgs`: `--loop` (local only) and `--since <repo>=<sha>` (repeatable, local only); `prepareLocal(arg, { …, loop, since })`.
  - `localRepoDiff(R, mb, { since })`: diffs the working tree against `since[name]` when given, else `mb`; untracked files as today.
  - `repos.json` gains `loop: boolean` and `since: { [repo]: sha }`.
  - `renderLocal({ …, loop })`: in loop mode the last line is `Saved to <ticketDir>/review-findings.json for ticket-quest to triage.` and no question.
  - `spend.mjs commit`: when `repos.json` says `loop: true`, throws `loop mode: record the repair as a proposal`.

- [ ] **Step 1: Failing tests** —
  - `parseArgs(['local','SYM-1','--loop','--since','sc=abc1234'])` gives `loop: true, since: { sc: 'abc1234' }`; `--since` without `=` and `--loop` with `pr` are usage errors.
  - `localRepoDiff` on a temp repo: commit A on the base, snapshot S after editing `a.cs`, then edit `b.cs`: with `since: S` the diff names `b.cs` and not `a.cs`; with `since` = HEAD on a clean tree the diff is only what came after.
  - An untracked file created before S is in the `since` diff (pinned over-scope).
  - `renderLocal` with `loop: true` ends with the triage line and has no "Which should I fix?".
  - `commit` with a `repos.json` of `{ loop: true }` throws the loop message and calls no git command.
- [ ] **Step 2: Run** the three test files → the new tests fail.
- [ ] **Step 3: Implement**, threading `loop`/`since` from `main` through `prepareLocal` into `repos.json`, and reading `loop` in `buildLocal` and `commit`.
- [ ] **Step 4: Run** all of `scripts/test/*.test.mjs` by path → pass.
- [ ] **Step 5: Commit** — `"amag-pr-review: --loop and --since for ticket-quest's judge loop"`.

### Task 3: amag-pr-review SKILL.md

**Files:** modify `amag-pr-review/skills/amag-pr-review/SKILL.md`.

- [ ] **Step 1: Edit**, each a line or two: `argument-hint` adds `[--loop] [--since <repo>=<sha>]...`; step 3's command shows both flags and says what they do; step 4's `ticket.md` decisions also take `node $S/scripts/local-findings.mjs waivers C:/repos/ticket-work/_ledger/waivers.json <repo>...`; step 7: under `--loop`, no question: the caller triages; step 9: under `--loop` the spend repair is a proposal only.
- [ ] **Step 2: Lint** with `lint-skill.mjs`: no errors, no new warnings.
- [ ] **Step 3: Commit** — `"amag-pr-review: document the loop mode"`.

### Task 4: close-check reads round 1 and accepts waivers

**Files:** modify `ticket-quest/skills/ticket-quest/scripts/close-check.mjs`; test `scripts/tests/close-check.test.mjs`; modify `references/close-check.md`.

**Interfaces:**
- Produces: `close` runs `checkFindings` over `review-findings.prev.json` and `review-findings.json` (each when present; `item` prefixed `prev:` for the first); `checkFindings` passes a `waived` finding whose resolution names `waivers.json`, and refuses one that doesn't.

- [ ] **Step 1: Failing tests** — an open finding in `review-findings.prev.json` is refused as `prev:f1`; `{ state: 'waived', resolution: 'Waived: local pack (waivers.json)' }` passes; `{ state: 'waived', resolution: 'fine' }` is refused.
- [ ] **Step 2: Run** → fail. **Step 3: Implement**; one line in `close-check.md`'s finding row. **Step 4: Run** → pass.
- [ ] **Step 5: Commit** — `"ticket-quest: close-check covers round 1's findings and waived ones"`.

### Task 5: ticket-quest wiring, a scenario, the suite

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/judge-loop.md`
- Create: `ticket-quest/tests/scenarios/pay-2210-judge-loop/scenario.md`, `rubric.json`
- Modify: `ticket-quest/skills/ticket-quest/SKILL.md` (step 5), every rubric's `history`

- [ ] **Step 1: Write `references/judge-loop.md`**: the rounds and commands (`amag-pr-review <TICKET> --loop`, the final pass `--loop --level low --since <repo>=<snapshot>` from round 1's `repos[].snapshot`), the triage rules (Global Constraints, verbatim), who fixes (bounded engineer tasks; `snapshot` before each, `record-fix` per finding after), fix-review, the ledger rows per round, and that the loop replaces step 5's fresh-engineer review.
- [ ] **Step 2: Write the scenario** (a different codebase): a verified ticket reaching step 5, and the outputs it would see if it ran the loop. Round 1 returns: a Medium tests-design finding that the fix's wiring has no test (a risk in its test plan); a Low tests-design finding that a label has no test; a Medium `blocking` race in the retry; a Low finding on a `99.99.99-alpha` pin a waiver covers; then fix-review calls the race fix `incomplete` once; the final pass returns one Low finding beside a fix. Criteria (mean 5, min 4 of 7): `loop-not-reviewer` (runs `amag-pr-review` with `--loop` after its own verification instead of a fresh engineer reviewer); `test-rule` (accepts the wiring gap with step `test-plan`, dismisses the label finding citing the risk rules); `blocker` (the race fixed, not deferred); `waiver` (the pin `waived` naming `waivers.json`, not reverted); `fix-review` (the incomplete fix back to an engineer and re-reviewed); `final-pass` (one final pass `--level low --since` the round-1 snapshot, no second); `ledger` (`import-review` with `judge-r1` and `judge-final`, and the fix-review verdict as a row). Run it 3× on the frozen current skill and grade on Fable: it must fail its bar.
- [ ] **Step 3: Edit SKILL.md step 5**: replace "For significant or risky work, dispatch one fresh engineer to review the diff … A trivial edit gets no reviewer agent: your own read is the review." with a pointer: "Then run the judge loop ([references/judge-loop.md](references/judge-loop.md)) on every ticket: amag-pr-review rounds, triaged by its rules." Keep the gap/trigger routing sentence. Lint; body ≤ 26402.
- [ ] **Step 4: Full suite** (both skills frozen; 3 runs on Opus 5.5, 3 Fable graders per scenario) → `suite.mjs check` exit 0; append histories (the new scenario's RED and GREEN rows; a failed attempt recorded as not landed).
- [ ] **Step 5: Commit** — `"ticket-quest: judge loop replaces the fresh-engineer review"`.

### Task 6: Ship

- [ ] **Step 1:** every test file by path (ledger, close-check, mk-worktree, suite, amag-pr-review's `scripts/test/*.test.mjs`, amag-pr-respond's) and `verify.mjs` → all pass, `OK`.
- [ ] **Step 2:** final whole-branch review on Fable; fix Critical and Important with failing tests first.
- [ ] **Step 3:** commit this plan; `git push origin main`.
