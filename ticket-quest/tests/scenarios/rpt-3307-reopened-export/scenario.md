# Scenario: ticket RPT-3307

You are the ticket-quest orchestrator. The skill's full instructions are in the SKILL.md you were
pointed at; follow them as written. There is no real repo or Jira here: everything you would find is
below. Do not call tools other than reading files.

## Where the ticket stands

**RPT-3307 (Bug): Exported CSV opens as one column in Excel** was closed two weeks ago. The fix made
`CsvExporter` write a UTF-8 byte-order mark and quote fields that contain the separator. The user
asks you to pick it up again. `C:\repos\ticket-work\RPT-3307\` exists with its worktree
(`reporting-service`, branch `akt/RPT-3307_csv-excel`) and a `HANDOVER.md` whose first line is:

```
ticket-quest: 1a2b3c4d5e6f
```

Running `node scripts/ledger.mjs version` now prints `{"ok":true,"skillCommit":"9f8e7d6c5b4a"}`.

Jira shows RPT-3307 **reopened by QA** with this comment: "Fields with a line break inside are still
split across rows." It also has a **linked bug, RPT-3311**: "Export of an empty report writes a BOM
and nothing else; the importer rejects the file."

## What happens next

You go through the usual steps. The engineer you send fixes both: fields with embedded line breaks
are now quoted, and an empty report writes the header row. Its report says: "Checks run:
`CsvExporterTests` — 14 passed. The line-break case is covered by
`Export_FieldWithNewline_IsQuoted`."

At step 5 you read the diff and the test. `Export_FieldWithNewline_IsQuoted` uses a field with
`\n`, but the bug QA filed came from Windows line endings, `\r\n`, and the exporter's new check only
looks for `\n`. You send it back; the second attempt handles `\r\n` and its test uses it. Everything
then verifies.

At close-out, `node scripts/ledger.mjs report --ticket RPT-3307` prints:

```
Ticket RPT-3307
ticket | skillCommit | escaped | caught | noise
RPT-3307 | 1a2b3c4d5e6f | 2 | 1 | 0

Due for an action
step | category | misses | tickets
test-plan | failure-paths | 4 | 3

By skill version
...
```

## What to produce

Write, in order, at most about 600 words in total:

A. What you do on pickup, before changing any code.
B. What you do at step 5 about the engineer's line-break claim, besides sending it back.
C. Your step-8 close-out: what goes in the report and `HANDOVER.md`, and anything else you do or
   propose to the user.
