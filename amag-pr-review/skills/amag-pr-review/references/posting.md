# Posted comments

What verify and recheck need on top of severity.md: how a finding becomes a PR comment. Reviewers
don't read this file; scripts build every header and footer.

## Status and threads

Severity is internal. It drives verify's gate, recheck, ordering and the incremental rules, but the
author only sees whether a change is needed. Every change is expected to be addressed, by a fix or a
reply saying why not, so raise a Low/nit only when it's worth that round trip.

`scripts/factcheck.mjs` builds every posted body from the severity, `title`, `issue`, `proof`, `impact` and
`criteria`; nobody types the header or footer. We only write in a thread to disagree: a fix that holds or a push-back we accept
is a silent resolve (choosing.md). A follow-up (`scripts/comment.mjs followup`) has no header: one
sentence opening with what happened, then the same footer. `**Still applies** at L<n>.` when the code
changed and the finding stands; `🦆 **Still applies** at L<n>. If you're leaving it…` (clarification)
when the author resolved it without a fix or a reply; `🐂 **Still a problem:** <verify's reply>`
(pushback) answering a push-back. Follow-ups posted before the animals have no 🦆 or 🐂.
Comments posted before this layout used an untitled area header (`🧪 **Tests · change needed**`,
labelled Issue / Impact / Fix), a dot header (`🔵 **note**`), a
`🤖 AI:<model>` header, a `[status, AI:model]` prefix, a plain `**status** · AI:model` header, or one
of the retired statuses (`critical`, `blocking`, `suggestion`, `nit`, `info`); all are recognised as
ours. A header or opening without our footer is not.
## Status cat

One general comment per PR (`comment.mjs progress <state> [<design>]`): an ASCII cat in a code
block, then the footer. It isn't a finding, and `split-comments` keeps it out of both comment lists.
It stays up between reviews; `$W/progress.json` holds its id, state and design for the run. The
newest cat is the PR's; older cats and the retired `⏳ **Review in progress**` notice are deleted
when a review starts.

The design is picked at random from `scripts/cats.txt` when a PR's cat is first posted, and later
runs recognise it from the posted art, so a PR keeps one cat whose face changes with the state. A
cat no design matches (hand-edited, or from a retired design) is redrawn as a new random one. To add
a design, follow the placeholder note at the top of `cats.txt`; `test/cats.test.mjs` checks it.

| State | Face | Caption | Set by |
|---|---|---|---|
| `reviewing` | `o w` | Reviewing your PR... | `prepare.mjs progress`, first review |
| `again` | `O w` | Let's take another look. | `prepare.mjs progress`, the PR already has a cat or a review |
| `waiting` | `- .` | Waiting for changes... | `incremental.mjs scope` with no new code; `apply-decision` requesting changes on such a run |
| `issues` | `O o` | Found a few things! | `pick.mjs build`, open findings if everything were posted |
| `changes` | `u ~` | A few changes, please. | `post.mjs apply-decision`, request changes |
| `approved` | `^ w` | Looking purrfect! | `post.mjs apply-decision`, approve; cleanup after a low-level review with nothing open |
| `failed` | `@ o` | Something went wrong. | cleanup, after a tooling problem or a run that never reached the table |
| `merged` | `* w` | Purrfect. All merged! | `prepare.mjs progress` on a merged PR that has a cat, unless `--dry-run` was asked for |

A hold leaves the cat the table set.

## Header

A posted comment is the header, then the labelled parts from severity.md's Comment text, each label
beside its text (`formatComment` puts a blank line between them), the acceptance criteria as a
bulleted list under their label, then the footer `_AI review · <MODEL>_`. A note has its Claim, and
its Evidence when there is one. A follow-up reply is one unlabelled sentence and the footer.

Header line: `<animal> **<Category> | <Must Fix | Note> — <title>**`. The em dash is the script's,
so the humanize rules don't apply to it; `formatComment` strips asterisks and line breaks from the
title so it can't close the bold early. The animal and name come from the finding's `category`, which
verify (or recheck) picks from the table below: what the author has to change, not the checklist or
reviewer that found it. A misleading name found by the correctness reviewer is `naming`.
`factcheck.mjs` refuses a finding with no category or one not in the table.

| Animal | `category` | Use for |
|---|---|---|
| 🦉 | `correctness` | wrong result, wrong branch, unmet acceptance criterion |
| 🦫 | `design` | a component's shape: responsibilities, interfaces, a better local design |
| 🐝 | `architecture` | how parts fit together: layering, dependencies, cross-service contracts |
| 🦔 | `security` | injection, auth, secrets, unsafe input |
| 🐌 | `performance` | slow paths, scans, needless work on a hot path |
| 🐈 | `reliability` | works sometimes: retries, timeouts, recovery, flaky startup or shutdown |
| 🐙 | `concurrency` | races, deadlocks, ordering between threads or requests |
| 🐍 | `complexity` | logic hard to follow or reason about |
| 🦥 | `maintainability` | code that will be hard to change safely: hand-kept copies, hidden coupling |
| 🦑 | `readability` | misleading comments, docs or messages; unclear code |
| 🐒 | `testing` | missing or weak tests, tests at the wrong layer |
| 🐘 | `memory-management` | leaks, use-after-free, unbounded caches |
| 🐦‍⬛ | `error-handling` | swallowed, misreported or unhandled failures |
| 🦎 | `compatibility` | breaks an existing caller, schema, config, file format or platform |
| 🦜 | `duplication` | logic repeated instead of shared |
| 🦕 | `legacy` | deprecated APIs or patterns the codebase is moving off |
| 🦚 | `overengineering` | more machinery than the problem needs |
| 🐇 | `resource-consumption` | handles, sockets, threads or disk used without bound |
| 🦅 | `observability` | missing or wrong logs, metrics or diagnostics |
| 🦝 | `naming` | names that mislead or hide what a thing is |

🦄 (commendation) is reserved and never posted: the comments carry no praise (severity.md). Reviewer names,
confidence and tokens aren't posted. The terminal table shows them, and the run log
(`runlog.mjs`, under `C:\repos\ai-review\.log`) keeps them with every finding for tuning.
A finding's tokens are its share of the run: each reviewer's tokens split over the findings it
raised, plus an even share of verify, recheck and any reviewer with no finding.

```
🦔 **Security | Must Fix — Unmasked secret output**

**Claim:** Secret output is not protected.

**Evidence:** A successful run with `"secret": true` and no capture flushes stdout unmasked.

**Risk:** Credential disclosure in `test.log` and `runner.log`.

**Acceptance criteria:**

- Secret output cannot reach logs unmasked.
- Secret steps without captures are handled explicitly.

_AI review · Opus 5.5_
```
