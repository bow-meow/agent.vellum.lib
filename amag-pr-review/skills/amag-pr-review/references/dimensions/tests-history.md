# Tests and history

Tests are risk-based: only a behaviour whose regression would be a risk needs one. **A risk** is a
behaviour where a regression would be silent or found late, and cost something: what the change
exists to fix or manage, with its edge cases (boundaries, midpoints, null, negatives, the error
path, the concurrent case); a contract (API, message, schema, file format, config key, default);
shared code; waits, timeouts and concurrency; money, data integrity, security, permissions;
easy-to-get-wrong logic (parsers, calculations, state machines, business rules); code with earlier
fixes or reverts. **Not a risk:** the failure would be loud and immediate (compile error, crash on
start), visible at once (UI text, layout, a UI-only default), or a test could only restate the code
(a constant, a log message, a mock verifying a call); one-line delegation to tested code; generated
code and wiring. Size decides nothing: one line changing how money rounds is a risk. Risk is
judged against this change: a behaviour whose deciding code the change leaves as it is is no risk,
however important it is and whether or not a test covers it today. So is a rule the diff keeps (the
same declaration on both sides, or regenerated from one the change didn't touch: the diff shows it
kept), and what a loosened rule already let through.

## Look for
- **Coverage of risks**: each risky behaviour the change adds or alters has a test that would fail if
  it regressed. Name the behaviour and which kind of risk it is. A no-risk behaviour without a test
  is not a finding. Tested helpers don't cover the branch that combines them: when the decision the
  change exists for (which kind of input this is, which flow it takes) sits inline in a component or
  handler, it is untested however well the helpers it calls are.
- **Tests the change deletes or rewrites**: list what each removed assertion checked, and whether the
  code still does it (a value carried forward on save, a flag kept). A kept risky behaviour whose only
  test went with the change can now regress silently.
- **Do the tests of a risk prove it works?** Read them:
  - Does each new test assert the changed behaviour, or only that nothing throws?
  - Would it still pass against the old code? (If yes, it proves nothing about the fix.)
  - Are the risk's own edge cases covered: empty, null, boundary and midpoint values, negatives,
    the error path, the concurrent case for race fixes?
  - Over-mocking: the mock returns exactly what the code under test needs, so the test can't fail. A
    fake that sets a state flag (closed, connected, ready) at the same moment as the event under test
    hides when the real library sets it: check whether the library updates the flag before or after it
    rejects or notifies callers, and make the fake match.
  - A fake error, event or message built by hand with exactly the name, code or string the code under
    test matches on: the test passes whatever the real library produces. Use the library's own type
    where the test can import it.
  - A hand-kept table keyed by values another component produces (error codes to messages, event names
    to handlers) with no test that builds its keys from that producer: a rename falls through to the
    default silently.
  - A fix extracted into a small pure helper and tested only there: the call site that applies it (the
    guard reading its result, the order state is updated in, the timer that rechecks it) is the fix.
    Check a test drives the call site; otherwise the helper's tests still pass with the guard removed.
  - An absence assertion (no element, row, key or log line) that looks for a name or id only the
    removed code produced: nothing renders it any more, so it passes whatever comes back under a new
    name. Ask for a positive assertion of what is there now, or for the check to go.
  - An absence assertion whose test data never reaches the code that would produce the thing (an
    empty field sends the view down a placeholder branch, so the renderer under test never runs):
    it passes whatever that code does. Check the setup reaches it, or that the test says the check
    proves nothing there.
  - A test of a failure the change guards against that only reaches its mild form (slowed, not
    stuck; short of a deadline, not across it), or that enters by an internal call where the system
    enters another way (calling a stop method directly instead of the real shutdown path). It passes
    while the case the change exists for goes untested.
  - Tests changed to match new behaviour without the ticket asking for that change.
  - An assertion the test declares unprovable, a known gap, or out of its fault-injection or proof
    runs because "no input can make it fail": try changing several inputs together, so the earlier
    steps still pass and only that assertion fails. A claim that holds only for one input changed
    alone leaves a provable check unproved.
  - A test that asserts a value equals the constant or literal it is defined from only restates the
    code: it fails only on a deliberate edit. Don't count it as coverage of the behaviour.
  - A test or fixture that re-derives what the code under test computes (its own query for which
    records qualify, its own formula for an expected value) instead of calling it: compare the two on
    the inputs they treat differently (several matching rows, nulls, values past a length limit). A
    copy that disagrees fails on some data, or picks inputs the real code would reject.
- **A new test against the repo's written test rules**: read the testing section of the guides
  (CLAUDE.md, a contributing guide) at the root and in the test's directories, and check the test
  follows them (a rule asking for plain function tests with no mocks, and the test stands up a DI
  container with stand-in services).
- **Shared fixture setup** (a base class, an assembly-wide or one-time fixture setup): a requirement
  the change adds there (a seeded record, a permission level, a running service, a precondition it
  skips or ignores on) now fails or skips every test under it, including ones that never use it, and
  a skip still reads as a passing run. Move the requirement, or the skip, to the tests that need it.
- **Tests that change data they didn't create** (an existing role's permission, a seeded user's enabled
  flag, a pre-existing record they move or attach their own rows to, such as the first row a query
  returns) and restore it in `finally` or teardown: a killed run leaves it changed, and later runs pass
  or skip for the wrong reason. Create throwaway records under a per-run prefix, pre-cleaned by that
  prefix in setup, including the record the test moves or attaches its own rows to.
- **Teardown that assumes the test got far**: a cleanup step that acts on state only a run reaching
  that point has (a control on a page the test opens, a record it creates mid-test) with no check that
  the state exists: when the test fails early, the teardown fails as well and adds a second error on
  top of the real one. Guard the step on that state being present.
- **A test expecting a refusal that asks for a side effect it never asserts** (approve, publish,
  overwrite, send on success): if the refusal regresses, the request goes through with that side
  effect, and it can destroy state teardown cannot restore. Ask only for what the assertion needs.
- **Assertions that depend on the machine** (screen or window size, display scale, locale, time zone,
  installed fonts, core count) where nothing in the test or its harness sets that value: a README
  requirement or a comment naming the value doesn't set it, so the test fails, or passes for the wrong
  reason, on the next machine that differs. Have the test or harness set it (a fixed viewport or window
  size, an explicit culture).
- **History**: the history file in your material lists, per changed file, recent commits whose
  message mentions fix/revert/regress. If one touched the code this change alters, read the current
  code around it and check the change doesn't undo that fix. Name the commit. You have no shell, so
  keep this to what the file and the worktree show.

## Don't flag
- A missing test for a no-risk behaviour (above): a label or UI text, a UI-only default, a log line,
  a constant, wiring, one-line delegation to tested code.
- Missing edge cases for a behaviour that isn't a risk.
- A missing test for a behaviour the change can't alter (above), even on a contract nothing tested
  before: requests a loosened rule already accepted, a limit the diff keeps.
- A test the change added for a no-risk behaviour, unless it costs something real (slow, flaky,
  touches shared state): then Low/nit, suggesting it be removed.

## Severity hints
- A bug fix with no test that fails on the old code → Low (Medium if the ticket is a regression),
  when the bug is a risk by the list above; not raised otherwise.
- A repro from the ticket or its QA comments (each input or step it names) with no test that would
  fail if that bug came back → Medium (severity.md). Check the test runs where the bug lives: a
  model/view desync needs the binding, so a handler test on a bare element can't catch it. The fix
  must name a test that would fail on the reported bug, not more cases for a test that can't. A fix
  made of several parts (a client option plus a recovery handler) needs a test per part: a test that
  fails without one part says nothing about the other.
- A change that reverts an earlier fix → Medium or High depending on what the fix protected.

## Team history
- Go unit tests in amag.natsEmbedded must not touch the real HKCU key (Software\Group4\Multimax\Multimax) or the installed Symmetry DB (an empty connection string resolves to it). Put them behind the integration build tag, or use a value that can't connect.
- Tests that pass for the wrong reason or pin a known bug: broker-denial tests that accept any non-404 error (including no-responder when the server is down); "cold start" tests where a cache still hits; assertions that hold whether the cache hit or a probe ran; tests asserting a broken state is correct, which the eventual fixer has to invert.
- Tests against real OS behaviour (sockets, loopback, file system, clocks): the OS often fills in what the code under test was meant to do (it picks a source address by route, loops a host's own sends back, creates a missing directory), so the assertion holds with that code removed. Assert something only the code under test produces, and check each of several sends separately rather than "any arrived".
- Integration fixtures must follow the production path: Sentinel machine ports created encrypted with AES keys, per-run GUID prefixes plus cleanup instead of fixed names, databases left clean for a re-run.
- esg-ng-core-m33: when a driver or PAL signature changes (e.g. to return bool_t), the mocks (drv_uartMock etc.) and test names must follow, and the unit tests must still build. Ask whether hardware-dependent changes were run on the modified board.
- NatsCodeGen behaviour changes get a golden-output fixture (test/golden definitions + verify.sh). Validation conformance vectors should cover the case between neighbouring vectors (e.g. a digit string that matches the pattern but overflows long).
