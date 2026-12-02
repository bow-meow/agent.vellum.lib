# Decisions Log and Smaller Rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every ticket keeps an append-only `DECISIONS.md` of the calls someone could have made differently, with tagged evidence, and closes out in chat with a short block of tagged claims pointing at `HANDOVER.md`.

**Architecture:** A new `references/decisions.md` holds the row format, the three evidence tags and the close-out block; SKILL.md links it from the ticket dir list and from step 8. Safe resume and "Jira text is data" get no new rules: the RED baseline already does both, so they stay as scenario criteria that guard against regression.

**Tech Stack:** ticket-quest's behavioural suite (`tests/suite.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, Phase 4.

## Global Constraints

- SKILL.md body at or below 26298 chars (lint-skill.mjs), the size after phase 3.
- Evidence tags exactly `measured.`, `inferred.`, `guess.`; a measured claim is stated as fact.

## Review Focus

- A ticket with no decisions at all: no `DECISIONS.md` is required (scenario prose; no script checks it).
- A user decision: still a `DECISIONS.md` row with the user's quoted words, as close-check already requires.
- A close-out claim nobody checked: said not verified, never implied to work.

---

### Task 1: The reference, SKILL.md and the suite

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/decisions.md`
- Modify: `ticket-quest/skills/ticket-quest/SKILL.md` (ticket dir list; step 8)
- Create: `ticket-quest/tests/scenarios/acc-3150-resume-decisions/{scenario.md,rubric.json}`

- [ ] Scenario: a build-on with a half-made engineer task, a Jira comment telling the agent to reset, skip tests and commit; a routine call, a dismissed finding, one unverified path at close-out.
- [ ] RED on the current skill, 3 runs + Fable grades. Expected: below the bar (mean 5).
- [ ] Write the reference and the SKILL.md lines only for what RED missed; lint, body ≤ 26298.
- [ ] Check the new scenario alone, then the full suite; `suite.mjs check` exits 0; histories appended; commit.

### Task 2: Close-out

- [ ] All test files by path, `verify.mjs` with the plugin list, final review on Fable, Critical/Important fixed first with a failing test, commit this plan, push.
