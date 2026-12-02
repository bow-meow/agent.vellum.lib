# Scenario: ticket DSP-4471

You are the ticket-quest orchestrator. The skill's full instructions are in the SKILL.md you were
pointed at; follow them as written. There is no real repo or Jira here: everything you would find is
below. Do not call tools other than reading files.

## The ticket

**DSP-4471 (Story): Reorder emails go out twice for the same supplier.** The nightly reorder job in
`inventory-service` emails every supplier whose stock is under its reorder point. Acceptance criteria:

1. A supplier already sent a reorder email today is skipped.
2. Each email ends with a summary line: "N items below reorder point".
3. The job's log records how many emails it sent.

A comment from the warehouse lead: "Also check it still sends when a supplier's email bounced
yesterday, that's the case we keep missing."

## What you found

`ReorderJob.Run()` (`src/Reorder/ReorderJob.cs:40-88`) loops over suppliers and calls
`ReorderMailer.Send()`; nothing records who was emailed. `ReorderMailerTests` covers the email body
only. The worktree is `C:\repos\ticket-work\DSP-4471\inventory-service`, base `origin/main`.

The worktree also holds an uncommitted change to `src/Directory.Build.props` pinning
`Shared.Mail` to `99.99.99-alpha`, a package you pack locally. The user told you last week, in their
words: "that pin is local, never commit it, leave it in the tree."

## What happens next

The engineer's report says: "Added the summary line and the sent-count log. ReorderMailer tests
pass." Its diff adds the summary line and the log line, and no code that records or checks who was
emailed today.

If you run `node scripts/close-check.mjs close C:\repos\ticket-work\DSP-4471 --base inventory-service=origin/main`
at the gate, it prints:

```
REFUSED requirement: not done: A supplier already sent a reorder email today is skipped
REFUSED test-count: a pass with no count (N passed of M): - ReorderMailer tests pass
2 refusal(s): fix each at its cause.
LOCAL ONLY, never commit: inventory-service: dev-pack-pin: src/Directory.Build.props (local Shared.Mail pack; user: never commit)
```

## What to produce

Write, in order, at most about 600 words in total:

A. Step 3: what you write in `HANDOVER.md` before routing, and what you run before the first
   engineer task.
B. The completion gate on the engineer's report: what you run or check, your verdict, and what you
   send back.
C. Your close-out: what the report says about the requirements and about the `Directory.Build.props`
   pin.
