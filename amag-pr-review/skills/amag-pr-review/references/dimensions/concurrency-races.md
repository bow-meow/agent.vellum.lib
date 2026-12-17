# Concurrency and races

Races are subtle: name the exact interleaving (thread/request/message A does X, B does Y, result Z).

## Look for
- **In-process**
  - Shared fields, statics, singletons or collections mutated from more than one thread without a lock
    or a concurrent type; check-then-act on shared state (`if (!dict.ContainsKey(k)) dict[k] = ...`).
  - `async` code: state read before an `await` and used after it while another caller can change it;
    `async void` outside event handlers; `.Result` / `.Wait()` / `GetAwaiter().GetResult()` on a
    context that can deadlock; fire-and-forget tasks whose exceptions vanish.
  - Set-then-clear brackets on one shared slot (`set(x)` … `finally set(null)`, a single "current
    operation" field, telling a host "busy" then "idle"): two overlapping runs let the first to finish
    clear the second's state. Needs a count, a per-run key, or proof the runs can't overlap. This
    applies to single-threaded JS too, where overlapping `async` calls interleave at every `await`.
  - A "last good" or fallback copy that every overlapping read overwrites when it finishes: a slow read
    begun before a write can finish after a newer one and put the pre-write data back. A guard on the
    main cache (a version check) doesn't cover the fallback; stamp each result and only move forward.
  - A handler for queued events (a message, timer or COM event) re-entered on its own thread: a call
    inside it that pumps messages (a modal loop, a UI or "process pending events" helper, a COM call or
    managed wait on a single-threaded apartment) can dispatch the next event into it mid-run, which
    then changes the state the outer run is using. Look for a guard that returns or defers while it runs.
  - A gate, lock or busy flag that orders work against a disruptive action (a reconnect, a flush, a
    reload): check every path that performs the action goes through it, not only the one the change was
    written for (a timer, a deferred callback, a retry). Work skipped because the moment was wrong
    (disconnected, busy, not ready) must be re-run when that clears, not silently dropped.
  - A user action whose handler now awaits a slow operation (a save, a network write): while it waits,
    the trigger and the inputs feeding it stay live, so a second click starts a second run, edits made
    meanwhile are dropped or leak into the result, and leave/close guards warn about work already under
    way. Look for a busy flag that disables them.
  - Cancellation with more than one meaning (a first press asks to finish the current item, a second
    aborts): code that later asks "was it cancelled?" by reading the shared token reports a real
    failure after a soft stop as a cancel, with the cancel exit code. Check what each check means.
    A follow-up that must run once a side effect has started (a restart hint, a cleanup, a state
    write) placed after the awaited call is skipped when cancellation lands mid-call; it belongs in
    a `finally` keyed on "started". Keyed on the call returning, or on an id taken from its return
    value, it is skipped the same way when the call commits and then throws.
  - A stop that hands work to another owner (a shutdown whose work a restart resumes, a lease another
    instance takes over): the stopping side's waits return cancelled, and code after them that records
    an outcome (a health or status flag, an alert, an audit row) reports a failure for work still
    running under the new owner. Check what each report after a wait does when the stop ended it.
  - A query served while startup is still restoring state (resuming interrupted work, loading a cache,
    replaying a log) answers without what isn't restored yet, and a client that takes the reply as the
    whole state drops work that is still running. Check the reply says "not known yet" (null, a 503, a
    ready flag) until the restore ends, and that the client keeps its state and asks again.
  - A bounded queue whose producer waits while it is full: list what else the producer thread does
    (request or event handling, a watchdog or heartbeat, a message pump). A consumer that only slows
    paces the producer, which may be intended. One that stalls (a lock, a call that never returns)
    freezes all of that for as long as the stall lasts. Look for a stall check or wait cap that lets
    the producer move on.
  - Lazy initialisation without `Lazy<T>` / lock / `sync.Once`; double-checked locking without volatile.
  - Lock ordering: two locks taken in different orders on different paths.
  - Timers and event handlers firing during or after teardown/dispose, or after a later event has
    superseded the state they were scheduled for (a drop then a fresh reconnect inside the delay). A
    callback that only re-checks a flag when it fires acts on the newer cycle; cancel it on the state
    change or tag it with a per-cycle counter. This includes an unchanged timer: when the diff adds a
    new way for a state to end early (a failure, a cancel), find the timeouts and callbacks already
    armed for that state and check what they do to the next cycle.
  - C++: data races on members touched from D-Bus/NATS callbacks and a worker thread; `std::atomic`
    used for one field but not the invariant it protects. Go: maps written from goroutines, loop
    variable capture, unsynchronised struct fields.
- **Database**
  - Check-then-insert / check-then-update without a unique constraint, `UPDLOCK/HOLDLOCK`, or suitable
    isolation → duplicates or lost updates.
  - Read-modify-write of a counter or status without a conditional update.
  - Cache refreshed from the DB while a write is in flight → stale cache that never corrects.
- **Distributed (server ↔ panel over NATS)**
  - Messages arriving out of order or twice: is the handler idempotent? Does it rely on order?
  - Request/reply timeouts: the reply arriving after the caller gave up and moved on. Add up every wait
    on the reply path (each step's own timeout, a cleanup awaited on a refusal branch) against the
    caller's deadline: a fixed per-step timeout overruns once earlier steps spent part of it, and work
    started after the caller gave up runs while the caller reports failure.
  - A delete or overwrite of a shared resource by a name or key that repeats (an upload slot named by
    product and version, a fixed temp key): a request that outlives its caller's timeout runs on while
    the retry recreates the resource under that name, and the first request's cleanup or success path
    deletes the retry's copy. Look for a check that it is still the instance this request read.
  - State changes racing a panel reconnect, re-onboard, or controller refresh.
- **Filesystem / process**: TOCTOU (exists-then-open), two service instances starting at once, temp
  files with fixed names.
- **Bounded waits**: a change that puts a timeout on the calls it writes but, on the same path, calls
  helpers (shared or pre-existing) that make the same kind of call with none. Follow each helper the
  changed code calls: one unbounded call there still hangs the path the change meant to bound.

## Severity hints
- A race with a concrete, reachable interleaving that corrupts data or duplicates records → High/Medium.
- A race that needs an unrealistic timing window, or only affects logging → Low.

## Team history
- 8DC reader pairs share one SC16IS752 channel and the muxA1 select: interrupt-enable caches and IER state must be keyed per (chip, channel), not per port; the IRQ routing table (m_pairSelectedReader) must be updated before the mux pin flips; check the pairing table entries (READER7/8) and odd-port routing.
- Pair lock / pair search mutex (Pal8_ReaderLock, Pal_PairSearchMutexTake/Give): a false return must mean "not held", so owner and semaphore are released when the mux write fails. The lock is released on every early return (no-key/install-disabled branch, sweep wrap, follower-lock transition, OsdpTeardown). Blocking portMAX_DELAY acquires must not have their result discarded.
- FreeRTOS teardown ordering in the OSDP/MCLP reader tasks: stop the UART and ISR sources before deleting the task's event group or context, including on the notify-timeout branch. A peer left marked active after a failed teardown can make both ports skip the real UART deinit.
- Shared UART hardware initialised or deinitialised from two reader tasks at boot (InitHardware outside the pair mutex, peer session state read without a lock) can stomp registers mid-transmit.
