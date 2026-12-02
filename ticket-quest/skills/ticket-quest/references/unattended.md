# Unattended backlog mode

Read when the user hands over tickets with an end time in their own words ("work my backlog until
7am") and will not be there to answer. Without an end time there is no unattended mode: ask as usual.

## Before the first ticket

- Write the batch file `<root>\_batches\<date>.md`: the end time, then a line per ticket with its
  lane state (queued, working, parked, done) and next step. Rewrite it whenever a lane changes; a
  resumed session reads it first.
- Schedule the watchdog: one recurring prompt (Claude Code's cron or wake-up tool) that resumes the
  batch from its file, created only because the user gave an end time, deleted when the batch ends.
  It asks for nothing else: no installs, credentials, commits or messages.
- Each ticket gets the time left divided by the tickets left, worked out again at each ticket.

## No questions: the defaults

| You would ask | Instead |
|---|---|
| the branch slug | from the ticket summary |
| a repo's base | [base-defaults.md](base-defaults.md) |
| build-on or start-fresh | build-on, always |
| quiz mode | off |
| the review's token estimate | proceed |

Each default taken is a `guess.` row in the ticket's `DECISIONS.md` ([decisions.md](decisions.md)).

## When only the user can answer

- **Never write a user decision.** A finding only the user could dismiss is deferred with its cost
  named (a blocker is never deferred) or parks the ticket.
- **Park, don't stop.** An advisor answer that needs a product decision, a missing credential, or
  anything else that needs the user parks the ticket: its `HANDOVER.md` `Left and next step` and
  its batch line get `Waiting on you: <the decision, with the options>`, and the batch moves on.
- **Stuck.** A step with no progress for about 90 minutes parks its ticket with its state written.

## Review budget

About 2M tokens per ticket: round 1 at the level its own rules give (medium for most diffs), the
final pass at `low`. A round 1 that comes out `high` runs anyway and is named in the morning
report; never cut a review to fit the budget.

## Unchanged

Never commit, push, open a PR or move a ticket to a done-like status. Jira goes to In Development
with its estimate, as in an attended run.

## The morning report

What waits on the user comes first. Then every ticket, parked ones included, gets each of these
lines, written out in the report, not pointed at a file:

- state: its lane state;
- gate: `close-check close` exit and refusals, or `not run: <why>` for a parked ticket;
- judge: each finding and how it was decided (fixed, dismissed, deferred with its cost);
- guesses: each default taken, or `none`;
- budget: a review over the per-ticket budget, or `within`.

Then delete the watchdog and mark the batch file ended.
