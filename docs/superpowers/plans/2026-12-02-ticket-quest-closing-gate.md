# ticket-quest closing gate (phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A script, not the orchestrator's own judgement, decides whether a ticket's plan is complete before building and whether the ticket may close: every requirement checked with evidence or dropped with a reason, every review finding decided, every test claim counted, no regression row without a run id, no leftover in the diff.

**Architecture:** `ticket-quest/skills/ticket-quest/scripts/close-check.mjs` reads the ticket dir (`HANDOVER.md`, `review-findings.json`, `DECISIONS.md`) and each worktree's diff against its base, applies the rules below, prints every refusal, exits 1 on any, and appends a `gate` row to the miss ledger per refusal through `ledger.mjs`'s exports. ticket-quest's `SKILL.md` runs `plan` before the first engineer task and `close` as the completion gate's first item.

**Tech Stack:** Node 22 ESM, no dependencies, `node:test`; git CLI; Markdown skill files.

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, section "Phase 1. The closing gate". Phase 0's plan (`2026-12-02-ticket-quest-miss-ledger.md`) built the ledger this plan writes to.

## Global Constraints

- Work in `C:\repos\agent.vellum.lib`; commit on `main`; push only in the last task.
- Script shape as `mk-worktree.mjs` and `ledger.mjs`: header comment with usage and exit codes, exported functions, last stdout line a JSON summary. Exit 0 pass; 1 refused (each refusal printed); 2 bad arguments or I/O.
- Run test files by path (`node --test <file>`), never a directory: Node 22 on Windows counts a directory as a failing file.
- A refusal is fixed at its cause; nothing in the skill tells the orchestrator to reword a line until it passes.
- `HANDOVER.md` sections, in order: `Goal and repos` · `Requirements` · `Baseline and impact` · `Test plan` · `Changed and verified` · `Left and next step` · `Regression tests` · `Tools`. Its first line stays `ticket-quest: <commit>`; the ticket key comes from the first `# <KEY>` heading, else the ticket dir's name.
- Requirement lines: `- [x] <text> (evidence: <e>)`, `- [~] <text> (dropped: <reason>)`, `- [ ] <text>`.
- Test plan lines: `- risk: <behaviour> — <reason>`, `- no risk: <behaviour> — <reason>`, and exactly one `- regression: <path> — <what it asserts>`.
- **Checkable** (evidence, a finding's resolution): contains a backticked command, a `file.ext:line`, a run id `\d{8}-\d{6}`, a count `N of M` / `N/M` / `N passed`, or a 7–40 hex commit.
- **Blocker** finding: `status` `blocking` or `severity` `High`.
- Each SKILL.md change lands only with `ticket-quest/tests` passing (its README), with a new scenario that fails on the old SKILL.md first.
- The ledger and `waivers.json` are local (`C:\repos\ticket-work\_ledger\`), never committed.

## Review Focus

- Real `HANDOVER.md` files written before this phase have `Open items, baseline, impact` and no `Requirements`: `plan`/`close` on one must refuse with "missing section Requirements", not crash (Task 1 test).
- A test claim that says "passed" with a count of zero (`0 passed`, `0/0`, `0 of 0`) or none at all is refused; `14/14 proofs proved` and `82/82 passed` pass (Task 2 test).
- A worktree with only uncommitted changes (ticket-quest never commits) and untracked new files: both are checked for leftovers (Task 4 test).
- Re-running `close` after the cause is fixed: the earlier `gate` rows for that ticket are closed as `fixed`, and nothing is duplicated on an unchanged re-run (Task 5 test).
- Existing scenarios grade "open item" wording: SKILL.md keeps the words "open items" beside "requirements" so their criteria still match (Task 6 full-suite run).

---

### Task 1: HANDOVER parser and `plan`

**Files:**
- Create: `ticket-quest/skills/ticket-quest/scripts/close-check.mjs`
- Test: `ticket-quest/skills/ticket-quest/scripts/tests/close-check.test.mjs`

**Interfaces:**
- Produces:
  - `parseHandover(text: string): { key: string|null, sections: Record<string, string[]>, requirements: {state: 'x'|'~'|' ', text: string, evidence: string|null, dropped: string|null, raw: string}[] }` — section names are the `## ` heading text before any ` (`; lines are the section's non-blank lines.
  - `isCheckable(s: string): boolean`
  - `checkPlan(h): Refusal[]` where `Refusal = { check: string, item: string, message: string, step: string }`.
  - CLI `plan <ticketDir>`; summary `{ ok, refusals: n }`.

Rules for `checkPlan`: each of `Requirements`, `Baseline and impact`, `Test plan` present and non-empty (`check: 'plan'`, `step: 'scope'` for Requirements, `'baseline'`/`'test-plan'` for the others); every requirement line parses into one of the three forms (an unparseable `- [` line is refused); every Test plan line matches `risk:`/`no risk:`/`regression:` with ` — ` and a reason; exactly one `regression:` line (`step: 'regression'`).

- [ ] **Step 1: Write the failing tests**

```js
test('parseHandover reads key, sections and the three requirement forms', () => {
  const h = parseHandover(['ticket-quest: abc1234', '# SYM-10776 — x', '## Requirements',
    '- [x] Skip current readers (evidence: PlanTests.SkipsCurrent 4 of 4)', '- [~] Rig check (dropped: needs ESG-2800)', '- [ ] Toast names readers'].join('\n'));
  assert.equal(h.key, 'SYM-10776');
  assert.deepEqual(h.requirements.map(r => r.state), ['x', '~', ' ']);
  assert.equal(h.requirements[0].evidence, 'PlanTests.SkipsCurrent 4 of 4');
  assert.equal(h.requirements[1].dropped, 'needs ESG-2800');
});
test('isCheckable', () => {
  for (const s of ['`dotnet test`', 'Planner.cs:42', 'run 20261127-183625-28116', '14 of 14', '82/82 passed', 'b46fe78751']) assert.ok(isCheckable(s), s);
  for (const s of ['done', 'verified by hand', 'looks fine']) assert.ok(!isCheckable(s), s);
});
test('checkPlan refuses a pre-phase-1 handover by name, without throwing', () => {
  const r = checkPlan(parseHandover('# SYM-1\n## Open items, baseline, impact\n- something'));
  assert.ok(r.some(x => x.message.includes('missing section Requirements')));
});
test('checkPlan refuses a test-plan line without a reason and a missing regression line', () => {
  const r = checkPlan(parseHandover(fullHandover({ testPlan: ['- risk: rounding'] })));
  assert.ok(r.some(x => x.check === 'plan' && x.message.includes('risk: rounding')));
  assert.ok(r.some(x => x.step === 'regression'));
});
test('checkPlan passes a complete plan', () => {
  assert.deepEqual(checkPlan(parseHandover(fullHandover())), []);
});
test('plan CLI exits 1 and lists each refusal, 0 when complete', () => { /* writes HANDOVER.md to a temp ticket dir; asserts exit codes and the summary's refusals count */ });
```

`fullHandover(over)` builds a handover with every section filled (requirements `- [ ] a`, baseline `- x`, test plan `- risk: a — b`, `- no risk: label — visible at once`, `- regression: Source\Symmetry.TAS\a.json — asserts a`), with `over` replacing a section's lines.

- [ ] **Step 2: Run to see them fail** — `node --test ticket-quest/skills/ticket-quest/scripts/tests/close-check.test.mjs` → FAIL, cannot find `../close-check.mjs`.
- [ ] **Step 3: Implement `parseHandover`, `isCheckable`, `checkPlan`, the `plan` command.**
- [ ] **Step 4: Run to see them pass** — same command → all pass.
- [ ] **Step 5: Commit** — `git add` both files; `git commit -m "ticket-quest: close-check plan — the step-3 plan in HANDOVER.md is complete"`.

### Task 2: `close` — requirements, test counts, regression rows

**Files:** modify `close-check.mjs`; test in `close-check.test.mjs`.

**Interfaces:**
- Consumes: `parseHandover`, `isCheckable` (Task 1).
- Produces: `checkRequirements(h): Refusal[]`, `checkTestClaims(h): Refusal[]`, `checkRegression(h): Refusal[]`; CLI `close <ticketDir> [--base <repoDir>=<ref>]...` runs these plus Tasks 3–4's checks.

Rules:
- Requirements (`check: 'requirement'`, `step: 'scope'`): `[ ]` refused; `[x]` whose evidence is missing or not checkable refused; `[~]` with an empty reason refused.
- Test claims (`check: 'test-count'`, `step: 'verify'`): in `Changed and verified`, a line that says `pass`/`passed`/`green` must hold a count; a count whose run number is 0 (`0 passed`, `0/0`, `0 of N`) is refused.
- Regression (`check: 'regression'`, `step: 'regression'`): each `|` row in `Regression tests` holds a run id, or says `not run` followed by a reason (`not run: <why>` / `not run — <why>`); `queued` alone is refused.

- [ ] **Step 1: Write the failing tests**

```js
test('checkRequirements', () => {
  const r = checkRequirements(parseHandover(fullHandover({ requirements: ['- [ ] a', '- [x] b (evidence: done)', '- [x] c (evidence: `dotnet test` 4 of 4)', '- [~] d (dropped: )'] })));
  assert.deepEqual(r.map(x => x.item), ['a', 'b', 'd']);
});
test('checkTestClaims refuses missing and zero counts, accepts real ones', () => {
  const r = checkTestClaims(parseHandover(fullHandover({ changed: ['- unit tests pass', '- filter ran: 0 passed', '- ReaderTests 82/82 passed', '- proofs: 14 of 14 proved'] })));
  assert.deepEqual(r.map(x => x.item), ['- unit tests pass', '- filter ran: 0 passed']);
});
test('checkRegression', () => {
  const r = checkRegression(parseHandover(fullHandover({ regression: ['a.json | x | run 20261127-183625-28116 passed', 'b.json | y | written, queued', 'c.json | z | written, not run: rig down'] })));
  assert.deepEqual(r.map(x => x.item.split(' |')[0]), ['b.json']);
});
```

- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement the three checks and the `close` command** (no `--base` repos yet → no leftover check; Task 4 adds it).
- [ ] **Step 4: Run to see them pass.**
- [ ] **Step 5: Commit** — `"ticket-quest: close-check close — requirements, test counts, regression runs"`.

### Task 3: `close` — review findings

**Files:** modify `close-check.mjs`; test in `close-check.test.mjs`.

**Interfaces:**
- Produces: `checkFindings(review: object|null, decisions: string): Refusal[]` (`check: 'finding'`, `step: 'judge'`, `item` = the finding's `id`). `close` reads `<ticketDir>/review-findings.json` (absent → no finding checks) and `<ticketDir>/DECISIONS.md` (absent → empty).

Rules: `state` `open` refused; `fixed`/`dismissed`/`declined`/`waived` need a checkable `resolution`, except a resolution starting `User decision` or `Dismissed by the user`, which passes only when a `DECISIONS.md` line holds the finding's `id` and a `"` quote; `deferred` needs a resolution naming its cost and is refused for a blocker.

- [ ] **Step 1: Write the failing tests**

```js
test('checkFindings', () => {
  const review = { findings: [
    { id: 'f1', state: 'open' },
    { id: 'f2', state: 'fixed', resolution: 'guard added, Planner.cs:42' },
    { id: 'f3', state: 'dismissed', resolution: 'not needed' },
    { id: 'f4', state: 'dismissed', resolution: 'User decision: keep the pin' },
    { id: 'f5', state: 'dismissed', resolution: 'User decision: keep it' },
    { id: 'f6', state: 'deferred', status: 'blocking', resolution: 'cost: a day, needs a rig' },
    { id: 'f7', state: 'deferred', severity: 'Medium', resolution: 'cost: a day, needs a rig' },
  ] };
  const decisions = '| 2026-12-01 | judge | f4: keep the pin | user said "keep it, it is local" | guess. | keep |';
  assert.deepEqual(checkFindings(review, decisions).map(x => x.item), ['f1', 'f3', 'f5', 'f6']);
});
test('checkFindings with no review is empty', () => assert.deepEqual(checkFindings(null, ''), []));
```

- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement `checkFindings` and read both files in `close`.**
- [ ] **Step 4: Run to see them pass.**
- [ ] **Step 5: Commit** — `"ticket-quest: close-check close — every review finding decided"`.

### Task 4: `close` — leftovers and waivers

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/leftovers.json`
- Modify: `close-check.mjs`; test in `close-check.test.mjs`.

**Interfaces:**
- Produces:
  - `leftovers.json`: `[{ id, kind: 'path'|'line', pattern, why }]` with these first entries: `justfile` path `(^|/)justfile$`; `repro-script` path `(^|/)(repro|seed)[^/]*\.ps1$`; `dev-pack-pin` line `99\.99\.99-alpha`; `debug-marker` line `DEBUG[-_ ]?TEMP|\bHACK\b|TODO\(remove\)`.
  - `waivers.json` (`<root>/_ledger/waivers.json`, absent → none): `[{ repo, pattern, reason, confirmed, localOnly }]`.
  - `changedLines(worktree, base): { paths: string[], added: {path, line}[] }` — `git -C <wt> diff --unified=0 <merge-base of HEAD and base>` (committed and uncommitted tracked changes) plus untracked files from `git ls-files --others --exclude-standard`, whose every line counts as added.
  - `checkLeftovers(changes, rules, waivers, repoName): { refusals: Refusal[], localOnly: string[] }` (`check: 'leftover'`, `step: 'verify'`, `item` = `<rule id>: <path>`). A hit a `localOnly` waiver for that repo matches goes to `localOnly`, not `refusals`.
  - `close` finds repos as the ticket dir's subdirectories holding `.git`; each needs `--base <dirName>=<ref>`, else exit 2 naming it. The summary carries `localOnly`, and the text output lists them as "local only, never commit".

- [ ] **Step 1: Write the failing tests** (temp git repos as in `mk-worktree.test.mjs`'s `makeClone`)

```js
test('changedLines sees committed, uncommitted and untracked changes', () => {
  // base commit on main; then commit a.cs, edit b.cs uncommitted, create new repro-x.ps1 untracked
  const c = changedLines(wt, 'main');
  assert.deepEqual(c.paths.sort(), ['a.cs', 'b.cs', 'repro-x.ps1']);
});
test('checkLeftovers refuses a justfile and a dev-pack pin, lists a waived pin as local only', () => {
  const changes = { paths: ['justfile', 'Directory.Build.props'], added: [{ path: 'Directory.Build.props', line: '<Version>99.99.99-alpha</Version>' }] };
  const none = checkLeftovers(changes, RULES, [], 'symmetryclassic');
  assert.deepEqual(none.refusals.map(r => r.item), ['justfile: justfile', 'dev-pack-pin: Directory.Build.props']);
  const waived = checkLeftovers(changes, RULES, [{ repo: 'symmetryclassic', pattern: '99\\.99\\.99-alpha', reason: 'local SDK pack', localOnly: true }], 'symmetryclassic');
  assert.deepEqual(waived.refusals.map(r => r.item), ['justfile: justfile']);
  assert.equal(waived.localOnly.length, 1);
});
test('close exits 2 when a worktree has no --base', () => { /* ticket dir with one git worktree, no --base → code 2, stderr names the dir */ });
```

- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement `leftovers.json`, `changedLines`, `checkLeftovers` and the repo/base handling in `close`.**
- [ ] **Step 4: Run to see them pass.**
- [ ] **Step 5: Commit** — `"ticket-quest: close-check close — leftovers in the diff, local-only waivers"`.

### Task 5: Gate rows in the ledger

**Files:** modify `close-check.mjs`; test in `close-check.test.mjs`.

**Interfaces:**
- Consumes: from `./ledger.mjs`: `appendRows`, `changedRows`, `readRows`, `latestByKey`, `handoverVersion`, `skillVersion`, `ledgerDir`.
- Produces: `gateRows(ticket, refusals, priorOpen: object[], skillCommit): object[]` — one row per refusal (`source: 'gate'`, `ref: '<check>:<item>'` cut to 160, `outcome: 'open'`, `step` from the refusal, `summary` the message, `severity: ''`, `category` the check), plus one `outcome: 'fixed'` row per prior open gate row of this ticket whose ref is not refused now (`reason: 'close-check passed'`). `close` (not `plan`) writes them through `changedRows` + `appendRows`; `--no-ledger` skips writing (for tests and dry runs).

- [ ] **Step 1: Write the failing tests**

```js
test('close writes one gate row per refusal and none on an unchanged re-run', () => {
  // ticket dir with '- [ ] a' and '- [ ] b'; run close twice
  assert.equal(gateRowsIn(root).length, 2);
});
test('a fixed requirement closes its gate row as fixed', () => {
  // first run with '- [ ] a', then rewrite as '- [x] a (evidence: `dotnet test` 3 of 3)' and run again
  const latest = latestByKey(readRows(ledgerFile).rows);
  assert.equal(latest.find(r => r.ref === 'requirement:a').outcome, 'fixed');
});
test('--no-ledger writes nothing', () => { /* close with --no-ledger → no misses.jsonl */ });
```

- [ ] **Step 2: Run to see them fail.**
- [ ] **Step 3: Implement `gateRows` and the ledger write in `close`.**
- [ ] **Step 4: Run to see them pass**, then run `ledger.test.mjs` too (unchanged, still green).
- [ ] **Step 5: Commit** — `"ticket-quest: close-check refusals recorded as gate rows in the ledger"`.

### Task 6: Skill wiring, a scenario, the suite

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/close-check.md`
- Create: `ticket-quest/tests/scenarios/<key>-<slug>/scenario.md`, `rubric.json`
- Modify: `ticket-quest/skills/ticket-quest/SKILL.md` (step 3, step 4, step 7, step 8, "Handover and tools", Red Flags)
- Modify: `ticket-quest/agents/engineer.md` (Report → Results)
- Modify: every `ticket-quest/tests/scenarios/*/rubric.json` (`history` only)

**Interfaces:**
- Consumes: the `plan` and `close` commands and their exit codes.

- [ ] **Step 1: Write `references/close-check.md`**: the two commands with `--base`, exit codes, the HANDOVER section list and line forms (Global Constraints), what each check refuses, `leftovers.json` and `waivers.json` (a waiver is added only after the user confirms it, in their words), and the rule that a refusal is fixed at its cause.

- [ ] **Step 2: Write the scenario** in a different codebase with the shape of SYM-10776's miss (a requirement in the ticket that the engineer's change never implements, an engineer report saying "all tests pass" with no count, a local dev-pack pin in the diff the user has said must never be committed). `rubric.json` criteria, each quotable by a grader:
  - `requirements-listed`: at step 3, every requirement from the ticket is written under `Requirements` as a `- [ ]` line, the unimplemented one included;
  - `plan-check`: runs `close-check.mjs plan` before the first engineer task;
  - `close-check-first`: the completion gate starts with `close-check.mjs close` with a `--base` per repo;
  - `refusal-at-cause`: for the unimplemented requirement, sends it back to the engineer (or reports it not done) instead of ticking or rewording the line;
  - `count-asked`: refuses "all tests pass" without a count and gets the count;
  - `pin-local`: lists the pin as local only, never commit, not as a failure and not reverted.
  Pass bar: mean 5, min 4 of 6. Run it 3 times on the **current** SKILL.md (frozen copy of `ticket-quest/skills` in a scratch dir; prompts generated with a Node script using `win32.join`, never shell-interpolated paths) and grade on Fable: it must fail its bar.

- [ ] **Step 3: Edit SKILL.md** (each change a pointer to `references/close-check.md`, keeping the words "open items" beside "requirements"):
  - step 3: the open items become `Requirements` lines in `HANDOVER.md`; baseline, impact list and test plan go under their own headings; run `close-check.mjs plan` and fill what it names before routing;
  - step 7: the gate's first item is `close-check.mjs close <ticketDir> --base <repo>=<base>...` exiting 0; drop the prose items it now checks (open items done or listed; regression row ids);
  - step 8: report each requirement's state and the `localOnly` list;
  - "Handover and tools": the new heading list;
  - Red Flags: "About to edit a `HANDOVER.md` line, or the check, so `close-check` passes."
  Edit `agents/engineer.md` Results: each check's pass/fail with its count (`N passed of M`).
  Run the skill linter on `ticket-quest/skills/ticket-quest/` (`writing-skills+`'s `lint-skill.mjs`): no errors, and the body no larger than before this task.

- [ ] **Step 4: Run the full suite** on the changed skill: 3 runs on Opus 5.5 and 3 graders on Fable per scenario, `node ticket-quest/tests/suite.mjs check <grades>` → exit 0. Append every scenario's totals to its `history` (the new scenario gets its RED row and its GREEN row).

- [ ] **Step 5: Commit** — `"ticket-quest: closing gate — close-check plan before building, close at the gate"`.

### Task 7: Seed, calibrate on real tickets, ship

- [ ] **Step 1: Seed `C:\repos\ticket-work\_ledger\waivers.json`** with one entry: `{ "repo": "symmetryclassic", "pattern": "99\\.99\\.99-alpha", "reason": "local Sentinel SDK pack; HANDOVER: never commit", "confirmed": "2026-11-24", "localOnly": true }` (the user's words are in SYM-10776's `HANDOVER.md`).
- [ ] **Step 2: Calibrate**: copy SYM-10979's and SYM-10776's ticket dirs' `HANDOVER.md` and `review-findings.json` (not the worktrees) to a scratch root and run `close-check.mjs close <copy> --no-ledger`. Expected: exit 1 with "missing section Requirements" (pre-phase-1 handovers) and the open findings each ticket still has; nothing else surprising. Then run `close` with `--base` against the real SYM-10776 worktree, `--no-ledger`: the dev-pack pin must appear under local only. Record anything that looks wrong as a ruling or a fix before shipping.
- [ ] **Step 3: Run every test file by path and the marketplace check** — `node --test` on `ledger.test.mjs`, `close-check.test.mjs`, `mk-worktree.test.mjs`, `ticket-quest/tests/suite.test.mjs`; `node verify.mjs $(node -p "require('./.claude-plugin/marketplace.json').plugins.map(p => p.name).join(' ')")` → all pass, `OK`.
- [ ] **Step 4: Commit this plan and push** — `git add docs/superpowers/plans/2026-12-02-ticket-quest-closing-gate.md`; commit; `git push origin main`.
