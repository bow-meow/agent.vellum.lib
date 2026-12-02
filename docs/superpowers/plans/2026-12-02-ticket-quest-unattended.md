# Unattended Backlog Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A batch handed over with an end time runs without questions: defaults logged as guesses, no user decisions written, blocked tickets parked, state in a batch file, a watchdog tied to the end time, nothing committed, and a morning report.

**Architecture:** A new `references/unattended.md` holds the whole mode; SKILL.md gets one pointer line beside "one ticket or ten". It reuses `DECISIONS.md` (`guess.` rows) from phase 4 and the judge loop's levels from phase 2.

**Tech Stack:** ticket-quest's behavioural suite (`tests/suite.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, Phase 5.

## Global Constraints

- SKILL.md body at or below 26258 chars (lint-skill.mjs), the size after phase 4.
- No end time in the user's words means no unattended mode.
- The watchdog asks for nothing: no installs, credentials, commits or messages.
- Review budget about 2M tokens per ticket; a `high` round 1 runs anyway and is reported.

## Review Focus

- A batch with no end time: attended behaviour, questions asked (reference text; scenario gives an end time).
- A finding only the user could decide: deferred with its cost or parked, never written as a user decision.
- A resumed session: reads the batch file first.

---

### Task 1: Reference, pointer, suite

**Files:**
- Create: `ticket-quest/skills/ticket-quest/references/unattended.md`
- Modify: `ticket-quest/skills/ticket-quest/SKILL.md` (one pointer line; trim to hold the size)
- Create: `ticket-quest/tests/scenarios/bkl-0700-unattended-batch/{scenario.md,rubric.json}`

- [ ] Scenario: three tickets until 7am; slug/base/build-on defaults, a ticket-fit finding only the product owner could settle, a product decision from the advisor, a `high` round 1, a step stuck for 95 minutes.
- [ ] RED on the current skill. Expected: below the bar (mean 8 of 10).
- [ ] Write the reference and pointer; lint; body ≤ 26258.
- [ ] Check the scenario alone, then the full suite; histories; commit.

### Task 2: Close-out

- [ ] Tests by path, `verify.mjs` with the plugin list, final review on Fable, fixes with a failing test first, commit this plan, push.
