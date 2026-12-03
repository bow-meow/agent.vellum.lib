# Posted comments

What verify and recheck need on top of severity.md: how a finding becomes a PR comment. Reviewers
don't read this file; scripts build every header and footer.

## Status and threads

Severity is internal. It drives verify's gate, recheck, ordering and the incremental rules, but the
author only sees whether a change is needed. Every change is expected to be addressed, by a fix or a
reply saying why not, so raise a Low/nit only when it's worth that round trip.

`scripts/factcheck.mjs` builds every posted body from the severity, `issue`, `impact` and `fix`; nobody types the
header or footer. We only write in a thread to disagree: a fix that holds or a push-back we accept
is a silent resolve (choosing.md). A follow-up (`scripts/comment.mjs followup`) has no header: one
sentence opening with what happened, then the same footer. `**Still applies** at L<n>.` when the code
changed and the finding stands, `**Still a problem:** <verify's reply>` answering a push-back.
Comments posted before this layout used a dot header (`🔵 **note**`), a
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

A "no" to the decision, or no answer, leaves the cat the table set.

## Header

A posted comment is the header, then the labelled lines from severity.md's Comment text, one per
part, each label beside its text (`formatComment` puts a blank line between them), then the footer
`_AI review · <MODEL>_`. A note or a follow-up reply is one unlabelled sentence and the footer.

Header line: `<icon> **<area> · <change needed | note>**`. The area comes from the finding's
`dimension` when it names a checklist (correctness 🐛, tests-history 🧪, design-quality 🏗️,
security 🔒, concurrency-races 🧵, resources-performance ⚡, sql 🗄️, docs 📄, styles 🎨,
ticket-fit 🎫, regression 🔁, claims 📝, approach 💡), else from the first reviewer that raised it, else `🔎 Review`. Reviewer names,
confidence and tokens aren't posted. The terminal table shows them, and the run log
(`runlog.mjs`, under `C:\repos\ai-review\.log`) keeps them with every finding for tuning.
A finding's tokens are its share of the run: each reviewer's tokens split over the findings it
raised, plus an even share of verify, recheck and any reviewer with no finding.

```
🧪 **Tests · change needed**

**Issue:** `Find` drops an import whose expanded path doesn't exist, and no import test uses `$(ProjectDir)` or `$(Configuration)`.

**Impact:** edits to a property sheet imported that way never rebuild the row, so the build keeps stale output.

**Fix:** add a test importing `$(ProjectDir)$(Configuration).$(Platform).props` and assert the file is returned.

_AI review · Opus 5.5_
```
