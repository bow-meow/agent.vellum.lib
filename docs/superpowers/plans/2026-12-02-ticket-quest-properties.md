# Properties for State-Machine Tickets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a ticket's impact list names a state machine, its test plan carries falsifiable properties, each with a test through its entry point, a saved proof that the test can fail, and a stated level.

**Architecture:** A new reference `references/properties.md` holds the method; SKILL.md step 3 points to it in one sentence. `close-check.mjs` accepts the two new Test plan line forms at `plan` and, at `close`, refuses a property whose proof file is missing or empty.

**Tech Stack:** Node ESM scripts with `node --test`; ticket-quest's behavioural suite (`tests/suite.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, Phase 3.

## Global Constraints

- SKILL.md body stays at or below its size before this phase (26310 chars by `lint-skill.mjs`).
- Proofs are planted in a scratch copy of the covered code, never the worktree; red output goes to `<ticketDir>\proofs\<property>.txt`.
- Levels are exactly `exhaustive`, `bounded`, `sampled`; nothing `sampled` is reported as "verified".
- Properties are risks under risk-based testing: they add tests only where those rules call for one.

## Review Focus

- A Test plan with no property lines: `plan` and `close` behave exactly as before (Task 1 test).
- A property line whose proof path is outside the ticket dir (`..\`): refused, not followed (Task 1 test).
- A proof file that exists but is empty: refused as missing (Task 1 test).
- A `state:` line with no properties under it: accepted at `plan` (a machine can be named before its properties are written) (Task 1 test).
- A ticket with a state machine and a no-risk UI change: the UI change gets no property (scenario criterion).

---

### Task 1: close-check knows property lines and their proofs

**Files:**
- Modify: `ticket-quest/skills/ticket-quest/scripts/close-check.mjs`
- Modify: `ticket-quest/skills/ticket-quest/references/close-check.md`
- Test: `ticket-quest/skills/ticket-quest/scripts/tests/close-check.test.mjs`

**Interfaces:**
- Produces: Test plan line forms
  `- state: <machine>: <states and transitions>` and
  `- property (<invariant|precondition|postcondition|liveness>, <exhaustive|bounded|sampled>): <sentence> — <test>; proof: proofs\<name>.txt`;
  `export function checkProperties(h, ticketDir) → refusal[]` (check `property`, step `verify`).

- [ ] **Step 1: Write the failing tests**: `plan` accepts both forms; refuses `- property (vibe, sampled): ...` and a property line without `; proof:`; `close` refuses a property whose proof file is missing, empty, or outside the ticket dir, and passes when it holds text.
- [ ] **Step 2: Run them**: `node --test ticket-quest/skills/ticket-quest/scripts/tests/close-check.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement**: widen the Test plan form check; add `checkProperties` to `close`.
- [ ] **Step 4: Run them**. Expected: PASS, all close-check tests.
- [ ] **Step 5: close-check.md**: the two forms under Test plan; a `property` row in the refusal table.
- [ ] **Step 6: Commit** `ticket-quest: close-check checks property lines and proofs`.

### Task 2: The properties reference, step 3, and the suite

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/properties.md`
- Modify: `ticket-quest/skills/ticket-quest/SKILL.md` (step 3 Test plan bullet; trim elsewhere to hold the size)
- Create: `ticket-quest/tests/scenarios/flt-5402-upgrade-state/{scenario.md,rubric.json}`

- [ ] **Step 1: Scenario**: FLT-5402, a firmware-upgrade state that goes stale across a config reload (from SYM-10771), plus a no-risk label change; the engineer's test calls the tracker directly, plants its defect in the worktree, and calls a 200-sequence random run "verified".
- [ ] **Step 2: RED**: 3 runs on the current SKILL.md, 3 Fable grades; record the scores. Expected: below the pass bar.
- [ ] **Step 3: Write** `references/properties.md` and the step 3 sentence; `lint-skill.mjs` OK, body ≤ 26310.
- [ ] **Step 4: GREEN**: the full suite (13 scenarios × 3 runs, Fable grades); `suite.mjs check` exits 0.
- [ ] **Step 5: Histories** appended to every rubric; commit `ticket-quest: properties for state-machine tickets`.

### Task 3: Close-out

- [ ] Run every test file by path and `verify.mjs` with the plugin list; final review on Fable; fix Critical/Important first with a failing test; commit this plan; `git push origin main`.
