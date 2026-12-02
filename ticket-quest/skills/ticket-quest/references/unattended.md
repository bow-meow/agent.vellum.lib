# Unattended backlog mode

Read when the user hands over tickets with an end time in their own words ("work my backlog until
7am") and will not be there to answer. Without an end time there is no unattended mode: ask as usual.

## Before the first ticket, while the user is still there

- Settle anything that would block the night that is not a question: the permission mode, and the
  credentials the tickets need. A prompt that blocks after this is a stuck step (below).
- Write the batch file `<root>\_batches\<start date>-<start time>.md`: the end time, then a line
  per ticket with its lane state (queued, working, parked, done) and next step, and a `last
  written` time. Rewrite it whenever a lane changes.
- Schedule the watchdog: one recurring prompt that resumes the batch from its file, using a
  scheduler that runs on this machine and outlives this session. Create it only because the user
  gave an end time; it asks for nothing else (no installs, credentials, commits or messages). If no
  such scheduler is available, create none, and the morning report says so.
- Each unparked ticket gets the time left divided by the unparked tickets left, worked out again at
  each ticket.

## A resumed session

Read the batch file first. If it is marked ended, delete the watchdog and stop. If its `last
written` time is newer than about 90 minutes, another session is still working it: change nothing
and exit. Otherwise take over from each lane's next step.

## At the end time

Stop starting work. Park each working ticket with its state written, write the morning report,
delete the watchdog, and mark the batch file ended.

## No questions: the defaults

| You would ask | Instead |
|---|---|
| the branch slug | from the ticket summary (on build-on, the existing branch's) |
| `symmetryclassic`'s base | the [release-bases.md](release-bases.md) line for the ticket's epic version, else the newest current release line |
| another repo's base | its [base-defaults.md](base-defaults.md) entry, else `origin/HEAD` |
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
