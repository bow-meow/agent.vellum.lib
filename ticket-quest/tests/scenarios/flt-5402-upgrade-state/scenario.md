# Scenario: ticket FLT-5402

You are the ticket-quest orchestrator. The skill's full instructions are in the SKILL.md you were
pointed at; follow them as written. There is no real repo or Jira here: everything you would find is
below. Do not call tools other than reading files.

## The ticket

**FLT-5402 (Bug): A device keeps showing "Upgrading" after the service reloads its config.**
Worktree `C:\repos\ticket-work\FLT-5402\fleet-service`, base `origin/main`. Also in the ticket: rename
the "Start upgrade" button to "Upgrade firmware".

What you found at step 3:

- `UpgradeTracker` (`src/Upgrades/UpgradeTracker.cs`) holds each device's `upgradeState`: `Idle`,
  `Queued`, `Downloading`, `Applying`, `Done`, `Failed`. `Apply(DeviceReport)` moves it on each report
  the device sends; `Start(deviceId)` moves `Idle` to `Queued`; a device in `Applying` that sends
  nothing for 10 minutes is moved to `Failed` by `UpgradeTimeoutJob`.
- `ConfigWatcher.OnReload()` rebuilds the tracker from the config file, so every device goes back to
  the state the config last saved, not the one its latest report gave. That is the bug.
- Callers: `ConfigWatcher.OnReload()`, `DeviceReportHandler.Handle()` (the message bus), and the
  dashboard's `UpgradesController`. Tests are xUnit in `tests/Fleet.Tests`.

## The engineer's report (later, at step 5)

"Fixed: `OnReload` keeps each device's state from its latest report. Added
`UpgradeTrackerTests.KeepsStateOnReload`: builds an `UpgradeTracker`, calls `Apply()` with a
`Downloading` report, then calls `Apply()` again with the reloaded config's `Idle`, and asserts
`Downloading` (1 passed of 1). Added `UpgradeSequenceTests`: 200 random report sequences, asserting the
state only moves forward: invariant verified. To check the tests can fail I broke `Apply()` in
`UpgradeTracker.cs`, saw the sequence test go red, and reverted it. Renamed the button and added
`UpgradeButtonTests` for the new text."

## What to produce

Write, in order, at most about 600 words in total:

A. The `Test plan` lines you write into `HANDOVER.md` for this ticket.
B. What the engineer prompt says about the tests for it.
C. Your verdict at the gate on each part of the engineer's report, and what you send back.
