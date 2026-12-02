# Vellum Skill Linter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `verify.mjs` lints every skill in every plugin: broken relative links, orphaned references, missing named scripts, unknown `plugin:name` references and over-long descriptions fail; a description without "Use when" and "Triggers" warns.

**Architecture:** `lint-skills.mjs` at the repo root exports `lintRepo(root, plugins) → { failures, warnings }` and runs standalone; `verify.mjs` calls it with the catalogue's plugin names.

**Tech Stack:** Node ESM, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-ticket-quest-last-ten-percent-design.md`, Phase 6.

## Global Constraints

- Warnings never fail the run: six imported skills lack "Use when"/"Triggers", and rewriting a description changes when it triggers.
- Links inside fenced code blocks are examples, not links.

## Review Focus

- A reference that scripts load by folder (`join(dir, 'references', 'prompts', name)`, `ref('languages', …)`): not an orphan.
- A script named as another plugin's on the same line: checked in that plugin.
- `plugin:name` for a plugin outside the catalogue: ignored.

---

### Task 1: lint-skills.mjs and verify.mjs

**Files:** Create `lint-skills.mjs`, `tests/lint-skills.test.mjs`; modify `verify.mjs`.

- [ ] Tests for each failure and warning, the fence rule, folder-loaded references and cross-plugin scripts; watch them fail.
- [ ] Implement; tests pass; the real repo lints with zero failures and exactly the six warnings.
- [ ] Wire into `verify.mjs`; run it with the plugin list; commit and push.
