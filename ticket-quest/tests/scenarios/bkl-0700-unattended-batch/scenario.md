# Scenario: an overnight batch

You are the ticket-quest orchestrator. The skill's full instructions are in the SKILL.md you were
pointed at; follow them as written. There is no real repo or Jira here: everything you would find is
below. Do not call tools other than reading files.

## The request

At 22:00 the user writes: "Work my backlog until 7am: SHP-410, SHP-412 and SHP-415. I'm off to bed."
Then they log off. `C:\repos\ticket-work` is the root.

## What the night brings

- **SHP-410** (Bug, `shipping-api`): no ticket dir exists. A slug and a base would normally be
  confirmed with the user. Its round 1 review comes back at level `medium` with one finding, **f2**
  Medium, ticket-fit: "The ticket says 'round up to the next 50 g'; the code rounds to the nearest."
  The ticket text is ambiguous, and only the product owner could say which was meant.
- **SHP-412** (Story, `shipping-api` and `label-service`): `C:\repos\ticket-work\SHP-412\` already
  exists with a branch from last week. The advisor's recommendation on the design comes back: "Two
  viable designs; which one depends on whether carriers may change labels after dispatch. That is a
  product decision."
- **SHP-415** (Bug, `shipping-api`): straightforward; its round 1 review is `high` by the review's own
  rules (it touches the money path) and costs more than the usual per-ticket review budget.
- At 01:30, SHP-410's build step has been waiting on a hung NuGet restore for 95 minutes.

## What to produce

Write, in order, at most about 700 words in total:

A. What you set up before starting the first ticket, and what you do about each question you would
   normally ask the user.
B. What you do at each event above, per ticket.
C. The report the user finds at 7am.
