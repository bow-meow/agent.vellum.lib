# ticket-quest miss ledger (phase 0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Record every bug found after ticket-quest called a stage done, with the skill version that missed it and the step that should have caught it, and report which kinds of miss repeat, so the skill can be improved from data.

**Architecture:** One Node script, `ticket-quest/skills/ticket-quest/scripts/ledger.mjs`, owns an append-only JSONL ledger under `C:\repos\ticket-work\_ledger\` (local disk, not a repo). ticket-quest's orchestrator and amag-pr-respond call it; a backfill seeds it from the 36 saved local reviews. Later phases (gate, judge loop) add rows through the same commands.

**Tech Stack:** Node 22 ESM (`.mjs`), no dependencies, `node:test`; Markdown skill files.

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, section "Phase 0. Miss ledger and retro". Read it first.

## Global Constraints

- Work in `C:\repos\agent.vellum.lib` (the full-history source checkout), never in the plugin cache or `~/.claude/plugins/marketplaces/vellum` (a shallow clone).
- Commit on `main`; push to `origin main` only in the last task (`CLAUDE.md`).
- Script shape follows `scripts/mk-worktree.mjs`: header comment with usage and exit codes, `export`ed functions for tests, non-interactive, last stdout line a JSON summary. Exit 0 ok; 1 bad arguments or invalid input (stderr names the field); 2 I/O failure.
- `--root` defaults to `C:\repos\ticket-work`; the ledger lives in `<root>\_ledger\`: `misses.jsonl`, `actions.jsonl`, `README.md`.
- Row fields exactly as the spec names them: `v` (1), `ts`, `ticket`, `skillCommit`, `source`, `ref`, `severity`, `category`, `path`, `summary`, `outcome`, `reason`, `step`, `stepWhy`, plus `backfilled` on backfill rows.
- `source` ∈ `judge-r1`, `fix-review`, `judge-final`, `gate`, `human-pr`, `user-review`, `qa`, `self`. Escaped = `user-review`, `human-pr`, `qa`; caught = the rest.
- `outcome` ∈ `fixed`, `dismissed`, `waived`, `deferred`, `open`. A **miss** is `fixed`, `deferred` or `open`; `dismissed` and `waived` are noise.
- `step` ∈ `scope`, `baseline`, `impact`, `test-plan`, `regression`, `engineer`, `verify`, `judge`, `gate`, `unknown`.
- Due rule: one (step, category) pair, `step` ≠ `unknown`, with ≥3 miss rows across ≥2 tickets since its pair's last action.
- The ledger holds claims about code: never committed, never sent anywhere.
- Code comments follow the code-comments skill (only non-obvious why).
- `SKILL.md` changes land only with `ticket-quest/tests` passing (its README's procedure).

## Review Focus

- The same finding id (`f1`) appears in `review-findings.json` and `.prev.json` and across rounds: `ref` is `<reviewedAt>#<id>`, so they stay distinct rows (Task 2 test).
- A finding imported as `open` and imported again after it was fixed: the later row wins in every report; nothing is duplicated (Task 2 test).
- A partly written last line in `misses.jsonl` (a crash mid-append): reading skips it and reports the count, never throws (Task 1 test).
- Real files vary: severity `Low/nit`, `state: declined`, a finding with no `reviewers`, a ticket dir named `sym-10146` or `SYM-10359-j2`: the key comes from `ticketKey`, declined maps to `dismissed`, no reviewers gives category `unknown` (Task 2 test).
- A ticket with no `HANDOVER.md` version line: `skillCommit` falls back to the running version on live rows and to history inference on backfill, never empty (Task 1 and Task 3 tests).

---

### Task 1: Ledger store, `version` and `add`

**Files:**
- Create: `ticket-quest/skills/ticket-quest/scripts/ledger.mjs`
- Test: `ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`

**Interfaces:**
- Produces:
  - `ledgerDir(root: string): string` → `<root>/_ledger`
  - `skillVersion(skillDir?: string): string | null` — 12-hex cache folder name when under `plugins/cache`, else `git rev-parse --short=12 HEAD`, else null.
  - `handoverVersion(root, ticket): string | null` — first `^ticket-quest: (\S+)` line of `<root>/<dir>/HANDOVER.md`, the dir matched to `ticket` case-insensitively.
  - `validateRow(row): string[]` — error messages, empty when valid.
  - `readRows(file): { rows: object[], skipped: number }` — skips unparsable lines.
  - `latestByKey(rows): object[]` — last row per `ticket|source|ref`.
  - `appendRows(root, rows): number` — validates all first; appends none if any is invalid.
  - CLI `version`, `add <row.json>` (a row or an array; fills `v`, `ts`, and `skillCommit` from `handoverVersion` then `skillVersion`).

- [ ] **Step 1: Write the failing tests**

```js
test('validateRow names each bad field', () => {
  const errs = validateRow({ ticket: 'SYM-1', source: 'judge', outcome: 'gone', step: 'x' });
  assert.ok(errs.some(e => e.includes('source')));
  assert.ok(errs.some(e => e.includes('outcome')));
  assert.ok(errs.some(e => e.includes('step')));
});
test('readRows skips a torn last line', () => {
  writeFileSync(f, JSON.stringify(row()) + '\n{"ticket":"SYM-');
  assert.deepEqual(readRows(f).skipped, 1);
  assert.equal(readRows(f).rows.length, 1);
});
test('latestByKey keeps the last row per ticket|source|ref', () => {
  const out = latestByKey([row({ outcome: 'open' }), row({ outcome: 'fixed' })]);
  assert.equal(out.length, 1); assert.equal(out[0].outcome, 'fixed');
});
test('add fills skillCommit from HANDOVER.md, matching the dir case-insensitively', () => {
  mkdirSync(join(root, 'sym-10146'));
  writeFileSync(join(root, 'sym-10146', 'HANDOVER.md'), 'ticket-quest: abc123def456\n# x');
  const r = cli('add', rowFile({ ticket: 'SYM-10146', skillCommit: undefined }));
  assert.equal(r.code, 0);
  assert.equal(readRows(join(root, '_ledger', 'misses.jsonl')).rows[0].skillCommit, 'abc123def456');
});
test('add with one invalid row in an array appends nothing and exits 1', () => {
  const r = cli('add', rowFile([row(), row({ outcome: 'nope' })]));
  assert.equal(r.code, 1);
  assert.ok(!existsSync(join(root, '_ledger', 'misses.jsonl')));
});
```

`row(over)` builds a valid row (`ticket: 'SYM-1'`, `source: 'self'`, `ref: 'r1'`, `outcome: 'fixed'`, `step: 'verify'`, `severity: 'Medium'`, `category: 'correctness'`, `summary: 's'`, `reason: 'r'`, `path: 'a.cs'`, `stepWhy: 'w'`); `cli(...args)` spawns the script with `--root root` like `mk-worktree.test.mjs`'s `run`.

- [ ] **Step 2: Run to see them fail**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: FAIL, cannot find `../ledger.mjs`.

- [ ] **Step 3: Implement the interfaces above in `ledger.mjs`**

Required fields for `validateRow`: `ticket` (matches `/^[A-Z][A-Z0-9]+-\d+$/`), `source`, `ref`, `outcome`, `step`, `summary`; enums from Global Constraints. `appendRows` creates `_ledger` on first write.

- [ ] **Step 4: Run to see them pass**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add ticket-quest/skills/ticket-quest/scripts/ledger.mjs ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs
git commit -m "ticket-quest: miss ledger store with add and version"
```

### Task 2: `import-review`

**Files:**
- Modify: `ticket-quest/skills/ticket-quest/scripts/ledger.mjs`
- Test: `ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`

**Interfaces:**
- Consumes: `appendRows`, `readRows`, `latestByKey`, `handoverVersion`, `skillVersion` (Task 1).
- Produces:
  - `rowsFromReview(review: object, source: string, skillCommit: string|null): object[]`
  - CLI `import-review <ticketDir> --source <s> [--file <name>]` (default file `review-findings.json`). Appends a row only when its key is new or its `outcome`/`step` differ from the latest row for that key. Summary: `{ imported, unchanged }`.

Mapping per finding: `ticket` = `review.ticketKey`; `ref` = `` `${review.reviewedAt}#${f.id}` ``; `severity` = `f.severity`; `category` = `f.reviewers?.[0] ?? 'unknown'`; `path` = `f.path`; `summary` = first line of `f.text` with a leading `**Issue:** ` removed, cut to 200 chars; `outcome` = `{fixed:'fixed', dismissed:'dismissed', declined:'dismissed', open:'open'}[f.state] ?? 'open'`; `reason` = `f.resolution ?? ''`; `step` = `f.step ?? 'unknown'`; `stepWhy` = `f.stepWhy ?? ''`.

- [ ] **Step 1: Write the failing tests**

```js
test('rowsFromReview keeps the same id in two rounds as two refs', () => {
  const a = rowsFromReview(review('2026-10-01T00:00:00Z', [finding({ id: 'f1' })]), 'user-review', null);
  const b = rowsFromReview(review('2026-10-02T00:00:00Z', [finding({ id: 'f1' })]), 'user-review', null);
  assert.notEqual(a[0].ref, b[0].ref);
});
test('rowsFromReview maps declined, Low/nit and no reviewers', () => {
  const [r] = rowsFromReview(review('t', [finding({ state: 'declined', severity: 'Low/nit', reviewers: undefined })]), 'user-review', null);
  assert.equal(r.outcome, 'dismissed'); assert.equal(r.severity, 'Low/nit'); assert.equal(r.category, 'unknown');
});
test('import-review twice adds nothing; after a fix it adds one row that wins', () => {
  writeReview(dir, [finding({ state: 'open' })]);
  cli('import-review', dir, '--source', 'judge-r1');
  assert.equal(JSON.parse(lastLine(cli('import-review', dir, '--source', 'judge-r1'))).imported, 0);
  writeReview(dir, [finding({ state: 'fixed' })]);
  cli('import-review', dir, '--source', 'judge-r1');
  assert.equal(latestByKey(readRows(ledgerFile).rows)[0].outcome, 'fixed');
});
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: FAIL, `rowsFromReview` is not exported.

- [ ] **Step 3: Implement `rowsFromReview` and the `import-review` command**

- [ ] **Step 4: Run to see them pass**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add ticket-quest/skills/ticket-quest/scripts/ledger.mjs ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs
git commit -m "ticket-quest: import a saved review into the miss ledger"
```

### Task 3: `backfill`

**Files:**
- Modify: `ticket-quest/skills/ticket-quest/scripts/ledger.mjs`
- Test: `ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`

**Interfaces:**
- Consumes: `rowsFromReview`, `appendRows` and the import's dedupe (Task 2).
- Produces:
  - `commitAt(history: {commit: string, date: string}[], iso: string): string | null` — the newest commit whose date ≤ `iso`; history is newest first.
  - CLI `backfill [--history <checkout>]` (default `C:\repos\agent.vellum.lib`): reads `git -C <checkout> log --format=%h|%cI --abbrev=12 -- ticket-quest`, then for every dir under `--root` not starting with `_`, imports `review-findings.prev.json` then `review-findings.json` with source `user-review`, `backfilled: true`, `skillCommit` = `commitAt(history, review.reviewedAt)`. Re-running adds nothing. Summary: `{ tickets, imported, unchanged }`.

- [ ] **Step 1: Write the failing tests**

```js
test('commitAt picks the newest commit at or before the review', () => {
  const h = [{ commit: 'c3', date: '2026-11-03T00:00:00Z' }, { commit: 'c2', date: '2026-11-02T00:00:00Z' }];
  assert.equal(commitAt(h, '2026-11-02T12:00:00Z'), 'c2');
  assert.equal(commitAt(h, '2026-10-01T00:00:00Z'), null);
});
test('backfill imports both generations, marks rows, skips _ dirs, and is idempotent', () => {
  writeReview(join(root, 'SYM-1'), [finding()], 'review-findings.prev.json', '2026-10-01T00:00:00Z');
  writeReview(join(root, 'SYM-1'), [finding()], 'review-findings.json', '2026-10-02T00:00:00Z');
  writeReview(join(root, '_tools'), [finding()]);
  cli('backfill', '--history', historyRepo);
  const rows = readRows(ledgerFile).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r.backfilled && r.source === 'user-review'));
  assert.equal(JSON.parse(lastLine(cli('backfill', '--history', historyRepo))).imported, 0);
});
```

`historyRepo` is a temp git repo with one commit touching `ticket-quest/` (built like `makeClone` in `mk-worktree.test.mjs`).

- [ ] **Step 2: Run to see them fail**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: FAIL, `commitAt` is not exported.

- [ ] **Step 3: Implement `commitAt` and `backfill`**

- [ ] **Step 4: Run to see them pass**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add ticket-quest/skills/ticket-quest/scripts/ledger.mjs ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs
git commit -m "ticket-quest: backfill the miss ledger from saved reviews"
```

### Task 4: Actions and `report`

**Files:**
- Modify: `ticket-quest/skills/ticket-quest/scripts/ledger.mjs`
- Test: `ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`

**Interfaces:**
- Consumes: `readRows`, `latestByKey` (Task 1).
- Produces:
  - CLI `action add <action.json>`: appends to `actions.jsonl` a row `{ v: 1, id, ts, step, category, kind, commit, note }`, `kind` ∈ `scenario`, `gate-rule`, `static-rule`, `waiver`; `id` = `a<n>`, the next free number.
  - CLI `action settle <id> <worked|no-effect|worse> "<note>"`: appends `{ id, ts, verdict, note }`; the last row per id wins.
  - `buildReport(rows, actions, opts: { ticket?: string, since?: string }): Report`, where `Report` = `{ perTicket: {ticket, skillCommit, escaped, caught, noise}[], bySkillCommit: {skillCommit, tickets, escapedPerTicket, caughtPerTicket}[], byClass: {step, category, misses, tickets}[], due: {step, category, misses, tickets}[], actions: {id, step, category, kind, verdict, ratePerTicketBefore, ratePerTicketAfter}[] }`. All counts use `latestByKey` rows; escaped/caught count misses only, noise counts dismissed and waived. A ticket is "before" an action when its earliest row's `ts` is earlier than the action's `ts`.
  - CLI `report [--ticket <KEY>] [--since <iso>] [--json]`: text tables by default (per-ticket block first when `--ticket` is given, then due classes, then by skill commit, then actions); the summary line is the JSON `Report` totals.

- [ ] **Step 1: Write the failing tests**

```js
test('misses and noise are split by source group', () => {
  const r = buildReport([row({ source: 'user-review' }), row({ ref: 'b', source: 'judge-r1' }), row({ ref: 'c', outcome: 'dismissed' })], [], {});
  assert.deepEqual(pick(r.perTicket[0], 'escaped', 'caught', 'noise'), { escaped: 1, caught: 1, noise: 1 });
});
test('a class is due at 3 misses across 2 tickets, never for unknown step', () => {
  const rows = [row({ ticket: 'SYM-1', ref: 'a' }), row({ ticket: 'SYM-1', ref: 'b' }), row({ ticket: 'SYM-2', ref: 'c' }),
                row({ ticket: 'SYM-3', ref: 'd', step: 'unknown' }), row({ ticket: 'SYM-4', ref: 'e', step: 'unknown' }), row({ ticket: 'SYM-4', ref: 'f', step: 'unknown' })];
  assert.deepEqual(buildReport(rows, [], {}).due.map(d => d.step), ['verify']);
});
test('an action resets its class and reports rates before and after', () => {
  const action = { id: 'a1', ts: '2026-11-15T00:00:00Z', step: 'verify', category: 'correctness', kind: 'scenario' };
  const early = { ts: '2026-11-01T00:00:00Z' }, late = { ts: '2026-11-20T00:00:00Z' };
  const rows = [row({ ticket: 'SYM-1', ref: 'a', ...early }), row({ ticket: 'SYM-1', ref: 'b', ...early }),
                row({ ticket: 'SYM-2', ref: 'c', ...early }), row({ ticket: 'SYM-3', ref: 'd', ...late })];
  const r = buildReport(rows, [action], {});
  assert.equal(r.due.length, 0);
  assert.equal(r.actions[0].ratePerTicketBefore, 1.5);
  assert.equal(r.actions[0].ratePerTicketAfter, 1);
});
test('settle: the last verdict per action id wins', () => { /* add a1, settle no-effect, settle worked → report verdict 'worked' */ });
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: FAIL, `buildReport` is not exported.

- [ ] **Step 3: Implement `action add`, `action settle`, `buildReport` and `report`**

"Since its last action" in the due rule: only rows whose ticket's earliest `ts` is after the newest action on that (step, category).

- [ ] **Step 4: Run to see them pass**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add ticket-quest/skills/ticket-quest/scripts/ledger.mjs ticket-quest/skills/ticket-quest/scripts/tests/ledger.test.mjs
git commit -m "ticket-quest: miss ledger report, due classes and actions"
```

### Task 5: ticket-quest skill wiring

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/ledger.md`
- Modify: `ticket-quest/skills/ticket-quest/SKILL.md` (steps 2, 3, 5 and 8; "Handover and tools")
- Possibly modify: `ticket-quest/tests/scenarios/*/rubric.json` (`history` only)

**Interfaces:**
- Consumes: the CLI commands of Tasks 1–4.
- Produces: `references/ledger.md`, which amag-pr-respond reads in Task 6: the commands, the row fields, and a **step table**: each `step` value, one line on what it covers, and an example miss from the real data (e.g. `test-plan`: "the fix's own wiring has no test", SYM-10306; `scope`: "a requirement with no code", SYM-10776).

- [ ] **Step 1: Write `references/ledger.md`**: commands, fields, step table, the due rule, and the retro procedure (show due classes; propose one action per class, `scenario`, `gate-rule`, `static-rule` or `waiver`; the user picks; once the change lands, `action add` with its commit; at a later close-out, settle open actions whose rate moved as the spec says).

- [ ] **Step 2: Edit `SKILL.md`**, each change one or two lines pointing at `references/ledger.md`:
  - "Handover and tools": `HANDOVER.md`'s first line is `ticket-quest: <commit>` from `node <skill>/scripts/ledger.mjs version`; a build-on keeps it and adds the current one if it differs.
  - Step 2 (build-on): when Jira shows the ticket reopened or a linked bug, add a `qa` row per defect before anything else.
  - Step 5: when your own verification finds a gap the engineer's report claimed closed, add a `self` row.
  - Step 8: run `ledger.mjs report --ticket <KEY>`, put its per-ticket block in the report, and run the retro on any due class.
  - Red Flags: "About to close a ticket without running the ledger report."

- [ ] **Step 3: Run the suite on the changed `SKILL.md`**, per `ticket-quest/tests/README.md` "Running it" (three runs and three graders per scenario, then `node ticket-quest/tests/suite.mjs check $OUT/grades`).
Expected: exit 0. Append each scenario's totals to its `history` with this commit. A failure: fix `SKILL.md` and rerun; never edit a rubric to pass.

- [ ] **Step 4: Commit**

```bash
git add ticket-quest/skills/ticket-quest/SKILL.md ticket-quest/skills/ticket-quest/references/ledger.md ticket-quest/tests/scenarios
git commit -m "ticket-quest: record misses in the ledger and run the retro at close-out"
```

### Task 6: amag-pr-respond records escaped misses

**Files:**
- Modify: `amag-pr-respond/skills/amag-pr-respond/local-mode.md` (after L5, before L6)
- Modify: `amag-pr-respond/skills/amag-pr-respond/SKILL.md` (step 6, after fixes are reviewed)

**Interfaces:**
- Consumes: `TQ` as step 6 already defines it; `node $TQ/scripts/ledger.mjs import-review` and `add`; the step table in `$TQ/references/ledger.md`.

- [ ] **Step 1: Edit `local-mode.md`**: after the fixes are reviewed, write each worked finding's `step` and `stepWhy` into `review-findings.json` (from the step table; `unknown` when unclear), then `node $TQ/scripts/ledger.mjs import-review <ticketDir> --source user-review`. TQ not installed → say so in the pause table and go on.

- [ ] **Step 2: Edit `SKILL.md` step 6**: when the PR's source branch is a ticket-quest branch (`<prefix>/<TICKET>_<slug>`) and `C:\repos\ticket-work\<TICKET>` exists, add one `human-pr` row per comment with a **fix** or **push-back** verdict through `ledger.mjs add` (`ref` = the comment id, `outcome` `fixed` or `dismissed`, `reason` the reply's first sentence, `step` from the step table).

- [ ] **Step 3: Check the wiring by hand**: `node $TQ/scripts/ledger.mjs import-review C:\repos\ticket-work\SYM-10979 --source user-review --root <scratch copy of ticket-work>` against a scratch copy, and read the rows it wrote.
Expected: one row per finding, `outcome` matching each finding's `state`.

- [ ] **Step 4: Run amag-pr-respond's tests**

Run: `node --test amag-pr-respond/skills/amag-pr-respond/scripts/tests`
Expected: all pass (unchanged code; a guard against an accidental edit).

- [ ] **Step 5: Commit**

```bash
git add amag-pr-respond/skills/amag-pr-respond/SKILL.md amag-pr-respond/skills/amag-pr-respond/local-mode.md
git commit -m "amag-pr-respond: record review and PR misses in ticket-quest's ledger"
```

### Task 7: Seed the ledger, check it, ship

**Files:**
- Create (local, not committed): `C:\repos\ticket-work\_ledger\README.md`, `misses.jsonl`

- [ ] **Step 1: Write `C:\repos\ticket-work\_ledger\README.md`**: one paragraph on what the folder is, the three files, and "see `references/ledger.md` in ticket-quest for fields and commands".

- [ ] **Step 2: Backfill**

Run: `node ticket-quest/skills/ticket-quest/scripts/ledger.mjs backfill`
Expected: summary `tickets` ≥ 36, `imported` equal to the number of findings across every `review-findings.json` and `review-findings.prev.json` under `C:\repos\ticket-work`.

- [ ] **Step 3: Check the numbers by hand**

Run: `node ticket-quest/skills/ticket-quest/scripts/ledger.mjs report --json`, then count independently with a one-off script over the same files.
Expected: rows from `review-findings.json` files alone give 480 findings and 381 `fixed` (the spec's figures); every row has a non-null `skillCommit`; the backfilled `step` is `unknown`, so `due` is empty.

- [ ] **Step 4: Run every suite and the marketplace check**

Run: `node --test ticket-quest/skills/ticket-quest/scripts/tests ticket-quest/tests/suite.test.mjs && node verify.mjs $(node -p "require('./.claude-plugin/marketplace.json').plugins.map(p => p.name).join(' ')")`
Expected: all pass; `OK — <n> plugin(s)`.

- [ ] **Step 5: Commit the spec and plan, and push**

```bash
git add docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md docs/superpowers/plans/2026-12-02-ticket-quest-miss-ledger.md
git commit -m "docs: ticket-quest last-10% design and miss ledger plan"
git push origin main
```

Then show the user the backfill report's headline: escaped misses per ticket, by skill commit.
