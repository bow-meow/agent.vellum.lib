# Correctness and contracts

## Look for
- Logic errors: inverted conditions, wrong operator, off-by-one, wrong variable, early return that skips
  cleanup, state updates or setup a later step relies on (logging started only after the checks whose
  failures it should record), switch/if chains missing a case the change introduced.
- A busy, re-entry or run-once flag set on entry (`if (busy) return; busy = true;`) whose set or reset
  the change touches: check every exit clears it, the normal path as well as the error path, and that
  a throw between the set and a step that must run (a restore, an unlock) can't skip that step for
  good. One left set makes every later call return early, often with nothing logged.
- Process-wide state (an environment variable, the working directory, the current culture) set for
  one call or child process and reset after it: the reset belongs in a `finally`, and must restore
  the previous value rather than clear it. Otherwise a throw leaves the setting in the caller's
  session, and a value the caller had set is lost.
- Recovery state a later run relies on (a leftover record, a marker, a checkpoint) kept in a store
  that discards old entries (a max age, a TTL, a size cap): past that limit recovery silently
  stops. Check the limit against how late the next run can come, and what that run does with
  leftovers it no longer has a record for.
- A safety check before a destructive action (drop, restore over, delete, overwrite) that inspects
  only some of what the action destroys (one database of the set it drops, one file of a folder it
  clears): check it covers every object the action touches, read from the code that does the destroying.
- Null / empty / default handling on new inputs and on values from DB, NATS, config and files.
- A comparison whose parser orders what it can't parse rather than rejecting it (a version, date or
  code where a malformed value sorts first or last): check every operand is shape-checked, not only
  the one the change controls. A value from another system (a device, a message, a file) is often
  trusted because today's producer formats it; if that drifts, the result is a confident wrong answer,
  not an error.
- A shape check on an identifier or version that accepts several spellings of one value (leading
  zeros, case, a trailing separator) where it is then stored as a key or matched as a string: one
  value gets two entries, and exact matches against the other spelling fail. Accept only the
  canonical spelling, or store it normalised.
- Input sorted into kinds by a marker (a first line, a magic prefix) to route it (refuse a damaged
  file of our format, pass anything else on). It fails both ways: damage to the marker itself (a
  byte-order mark, an extra field, a changed line ending) sends a damaged file of ours down the other
  route, and a marker accepted by exclusion ("any first line that isn't a hash is a signature") lets
  the check read deeper into foreign input, where a line that happens to match (a hex line, a version
  string) claims a file the old routing passed on. Check the format's other structure too, treat a
  partial match as damaged, and take a marker only on positive evidence of it.
- A uniqueness or count check over a mapped value where the mapping can fail to a shared sentinel
  (null, a default, 0): every unparsable input becomes the same value, so several bad inputs also
  report a duplicate that isn't there. Check the check runs only over the values that mapped.
- A check that excuses an item using a set gathered over a wider unit than the item (exemptions,
  matches or allow-lists collected per file, module or request, then tested per form, record or caller
  inside it): one item's entry excuses another's, and the check passes when it should fail. Check
  each item is tested only against entries from its own unit, on every branch that builds such a set.
- Shared code that tells two kinds of caller apart by whether an optional field is set (a row with a
  MAC address is a device, otherwise a reader): a blank value of that field in the first kind takes
  the second kind's branch. Have each caller pass in which it is.
- A failed call's result coalesced to an empty value (`?? []`, `?? {}`, `or []`) where the code then
  acts on the contents: a count, a confirmation or a "nothing to do" branch reports the failure as
  "none", and the action that follows still runs. Check that a failure stops the flow or shows as one.
  The same holds before the call returns: a count or "no items" text bound to a collection that starts
  empty reads as none while it loads. Show it only once a load has succeeded.
- A map or set that collects problems to report, keyed without the field that tells two of them apart
  (the file, owner or instance): a later `set` overwrites an earlier one and only the last is
  reported. Check every write to it uses the same full key.
- A client check that mirrors how the server treats an input (a whitespace-only value counted as
  absent, a value it trims or ignores) but runs only on some paths, such as only while the field is
  required: elsewhere the input passes, the server drops it and still reports success, so the user
  thinks it was saved. Check the guard covers every path the server's treatment applies to.
  The same drift when the client decides by a different signal than the server: a file's name or
  extension where the server reads its content. A file the server would accept is refused, and a
  renamed one takes the wrong path. Check the client tests what the server tests.
  When the client repeats a server rule outright (a validity or rating check), compare it guard by
  guard: a format or range check the server applies to each input but the copy applies to only one
  puts the same input in a different bucket on each side.
- "Unknown" outcomes: a lookup that times out, a read caught by `catch`, an empty result. Find what the
  code falls back to, follow that value to the final output (the URL, message or row it ends up in) and
  check it does what the comment on the fallback promises. "Treat it as X when unsure" is a common
  comment whose downstream still emits the not-X value because a later step needed data the failed
  read never produced. When the value guards a destructive action (stop, kill, drop, delete,
  overwrite), "couldn't check" must refuse or ask: a probe that returns empty on failure reads as
  "nothing in the way", a classifying lookup that fails drops items into the harsher branch, and a
  success that records nothing leaves the next unattended run choosing the destructive default.
  Compare with sibling probes in the change that do report "not checked".
- A filter or mapper that rewrites another component's message into a new shape, reading a field from
  where the producer is assumed to put it: check the producer's existing messages of the same family for
  where that field really lives, and what the rewrite emits when the field is missing or the payload
  doesn't parse. An empty or default replacement throws the original away; pass it on unchanged and log it.
- A reply whose error text the caller reads as a code (it matches the message against known values):
  check every error path returns one of the codes. A raw parse error or transport timeout passed straight
  through reaches the caller as an unknown code and is filed as the wrong kind of failure.
- Error handling: swallowed exceptions, broad `catch` that hides a real failure or reports every
  exception it takes as one specific cause ("file was moved", "timed out"), errors that leave state
  half-written (DB row written, cache not; message acked, work not done; an in-memory copy updated
  before the write it mirrors, so a failed write leaves memory claiming saved), missing rollback, a
  rollback or cleanup that only logs when it fails while recovery treats what it leaves as live work, a
  catch-all, timeout or new refusal branch that reaches the same outcome as its siblings without the
  save, audit, cancel or specific reason they go through, error paths that surface as an unhandled 500 or crash a service. A wrapper that acts on a thrown error (retry,
  reclassify, interrupt detection) never fires around a call that returns its failure as a value
  (`{ error }`, `undefined`, a status code): check what the wrapped call does on failure, and that
  every step of the protected sequence goes through the wrapper. A call moved to another entry point
  of the same wrapper (a lower-level overload or the base method, chosen for one option such as a
  cursor type or timeout) can drop a layer: compare both paths on failure, such as an outer retry that
  catches what the inner one rethrows, or a reconnect.
- A destination (stream, callback, handler) that throws to stop a library's read or download partway:
  check the library tolerates being abandoned. One that fills a bounded internal queue from a background
  loop can wait forever on dispose for the queued items no one will read, or stall a shared connection.
  Open its read loop; a safer stop is a flag plus discarding the rest, or a cancellation token it honours.
- A change that adds cleanup (discard, delete, rollback) for one failure of a call: list the call's
  other failures, including ones the code already let through before the change, and check each reaches
  the same cleanup or has a reason not to. One that falls to an outer catch that only logs leaves the
  thing behind.
- A rate limit or throttle on logging or alerts shared by several kinds of message: a frequent kind
  can hide a rarer, more important one for the whole window, and a "N suppressed" count written only
  when the next message gets through is never written if none follows.
- A new mode or kind of work run through existing shared code (a run that can't be resumed, a
  different job shown in an existing progress view): list every message, hint, label and summary that
  code prints and check each still reads right for the new kind, including the values it interpolates:
  a field that held a readable name for the old kind can hold an internal key for the new one, where a
  display name exists. Sibling hint paths often get the new flag in one place and keep the old advice
  in another.
- A confirmation before a destructive or hard-to-undo action: its default should be the safe answer,
  and keystrokes buffered while earlier work ran must not answer it. Compare with the change's other
  prompts.
- A retry or resend that is only safe because the receiver drops duplicates (a dedupe window, an
  idempotency key's retention, a unique key): check the retry's bound is read from that setting as
  configured, not a constant copied from its default. Shortened elsewhere, it lets a late resend be
  applied twice, usually as silent corruption rather than an error.
- Code that reads a library's state flag (`isClosed()`, `isConnected`, `readyState`) inside a callback
  or `catch` for that library's own event: check when the library sets the flag relative to firing the
  event. Many update it only after rejecting pending calls or notifying listeners, so the handler sees
  the old value and takes the wrong branch. Classify from the error or event itself where it can. If
  only its message text identifies it (no type, code or cause), check that a test against the real
  library pins that text or the versions it was checked on are recorded: a release inside the declared
  dependency range can reword it, and the case silently falls through to the generic branch.
- A draft or edit copy assigned into the committed state by reference (`saved.x = draft`) rather than
  copied: anything that later writes to the draft, including events firing after the commit, silently
  changes what counts as saved, and the next unrelated save persists it.
- A value derived from other records (a count, a total, a member list) cached on the record it
  describes and refreshed only when that record is saved: a change that reaches it through another
  record's path (a member deleted, moved or reassigned elsewhere) leaves it stale. List every path that
  changes its inputs and check each one refreshes the cache or publishes the change.
- State a device or outside source reported (a version, a model, a last reading), kept on a record
  whose address, owner or protocol can be edited: an edit that points the record at another device
  must clear it, or the new device is judged by the old one's data. This matters most when a blank
  report is ignored instead of clearing the value.
- A local copy of an entity rebuilt after a write from the request rather than the reply: check every
  derived field (counts, totals, flags) is recomputed or cleared with the fields the write changed. One
  carried over from before the write contradicts its neighbours.
- A user-confirmed action (a dialog's OK, a submit) that filters its work again after the
  confirmation and returns when nothing is left: the user asked for something and nothing happens,
  with no word why. Check every return after the confirmation tells the user, or keeps the action open.
- A rule that leaves items out of an operation (an eligibility check, a skip reason) while values shown
  about the same selection (a count, a mixed-kinds warning, whether an option is enabled) are worked
  out from the unfiltered set: the screen warns or disables over items that will never be sent. Check
  each such value comes from the same set the operation acts on.
- State recorded from per-item events (the item the user dragged, the rows an event lists as changed)
  when the action also moves other items as a side effect, or read while a responsive view shows a
  reduced form (single column, collapsed, scaled) and written back into the full-size model. Check what
  is saved for items the event didn't name, and what the model holds after an edit in the reduced view.
- Contract compatibility:
  - NATS messages / DTOs / generated API types: renamed or removed fields, changed types, enum values
    reordered or renumbered, changed defaults. Check old panel ↔ new server and new panel ↔ old server.
    New values and newly included items count too (a new reason code, entries a list now carries, a
    new kind of record in a shared store or key space): check each consumer's lookup maps and
    aggregations (a summary needing one shared reason, a total), and each existing path that takes an
    item from there by key and acts on it (sends, installs, deletes) assuming the old kinds: it now
    accepts the new kind unless it checks. The reverse too: each existing intake path (an upload, an
    import) that files content under an old kind's key now receives the new kind's content, and stores
    it there unless it checks the content's own type, not just that it is well formed.
  - DB schema: columns renamed/removed while old code or procs still use them; upgrade path from an
    existing customer install.
  - Public method signatures or behaviour relied on by other callers (grep callers in the worktree).
  - Config keys and file formats read by other components.
- A change that makes a stop or shutdown path take longer (a drain, a flush, a join): check the host's
  stop contract, such as a Windows service's wait hint and checkpoint, systemd's stop timeout or a
  container's grace period. The new worst case must fit it and keep reporting progress, or tools and
  installers report a failed stop even though the process exits cleanly.
- A time limit checked only between iterations, where one iteration can block without limit (a query
  with no timeout, a blocking call): the iteration in flight runs past the limit. Name what bounds a
  single iteration, and what happens to the work and its log line if a harder cut follows.
- Units and conversions: time zones, UTC vs local, milliseconds vs seconds, signed/unsigned. An
  unsigned size or count from outside (a header, metadata, a file) cast to a signed type for a limit
  check wraps negative past the signed maximum and passes `value > limit`; compare in the unsigned type.
- Culture and case: string comparisons that should be ordinal / case-insensitive, parsing that depends
  on the current culture. A gate that classifies a key or name with one case rule while another consumer
  of the same key uses the other: a key spelled in the other case skips the gate yet still matches
  downstream. Compare every comparer the key meets, and check the gate rejects what it doesn't classify.
- A size or length limit stated for one form of the input (the raw file, decoded text) checked against
  another (a wrapped, encoded or headered form), or before the form is known: the same content passes in
  one form and fails in the other. Check which form each check of the limit sees.
- Loops over a reader that fetches rows in batches (bulk/multi-row recordsets, paged result iterators):
  check the advance call moves one row, not one batch. A base-class "next" can skip the rest of the
  fetched batch, so only the first row of each batch is processed. Open the reader type to confirm.
- Work done per row while a result set is still open, through a helper that runs its own query on the
  same connection: without multiple active result sets the connection is still busy with the outer
  results, so the inner query fails, or a reconnect-and-retry layer re-runs the outer query and the
  remaining rows are silently lost. Open the helper to see whether it queries; collect the rows and
  close the reader first.
- A safety net (a reconcile, sweep or orphan check) for what a primary step can miss, skipped when that
  step fails: the failure is often exactly when it's needed, such as a step with no transaction that
  commits part of its work and then errors. Check the gate's premise ("a failure means the database is
  down") against what the failure path really does, retries and reconnects included.
- A read that falls back to a last-good, cached or empty copy when the live read is slow or fails,
  written for a display: check every caller. One that acts on the value (what to install, send, charge
  or delete) must know it got the fallback, and refuse rather than act on stale or empty data.
- A durable record of a state change (an audit row, an outbox message, a notification) written at a
  later milestone than the save of that state: a restart in between resumes from the saved state and
  never writes it. It belongs with the save, marked written so a resume doesn't repeat it.
- Dependents skipped because the step they wait on failed (children, later stages): check the reason
  they get when that step was never attempted (a deadline passed, a stop) rather than failed; a fixed
  "aborted" mislabels them.
- An orphan check or reconcile that only asks whether a record still exists: also check it still
  belongs to this owner (machine, tenant, shard, worker). A record moved elsewhere often notifies only
  its new owner, so the old owner's copy is the same orphan.
- Newer release branches: the forward-scan file's `drift` lists files this change touches that a
  release branch it will be rebased into has also changed, with those commits and a `diffFile` of that
  branch's change. Read it for a member the PR calls or a behaviour it relies on that the branch
  renamed, removed or changed. A concrete break after the rebase is Info with the commit named; overlap
  alone isn't a finding. Where nothing merges the destination forward into that branch (its history
  shows no earlier merge from it), also read the branch's copy for the old behaviour this change
  fixes: a fix the newer line doesn't carry regresses for anyone upgrading, so Info naming the branch
  and the code still needing the change. A file the branch moved (`renamedTo`) isn't a finding: git follows the move
  on a rebase or merge, and only content changed alongside it (`pureRename: false`) can need a look.

## Severity hints
- Breaking an existing caller's contract, data loss/corruption → High.
- Defect on a normal code path → Medium.
- Defect only on a rare, recoverable path → Low unless you can name the failure concretely.

## Team history
- In-memory caches in Symmetry services (SymmetryUserCache, cached nodes in NodeStateManager/HealthStatusManager): updated on the real write path and not only on the no-change path; the refresh listener started (SymmetryUserCache.Instance.Initialize / UserFactory.Initialize) in every service that reads the cache; the service account allowed to subscribe to the refresh notification. Prefer the existing cache lookup to a new ad-hoc query.
- JetStream consumers that ack in `finally` (e.g. MultimaxSupportService AuditCommandsHandler): any new call that can throw before the write, such as a DB lookup evaluated as an argument, loses the message for good. Make such lookups best-effort.
- License "degraded" checks: use the single ILicenseValidation.IsInDegradedModeAsync definition (DegradedMode or not Active). Don't add callers to the weaker per-service variant that ignores Active.
- Values that mean both "unset" and "error": an empty connection string that silently resolves to the installed Symmetry DB, zero-initialised tick timestamps read as "just now", register/status reads that return 0 on SPI or mutex failure. Ask for an explicit flag or a bool result plus out-param.
- WiX installer (UI__MainSymmetryUI.wxs, CustomActions_*): SQL-dependent checks must sit in both OverInstall paths (the OIW* fast path on WelcomeDialog and the OIS* chain in SqlServerSelectionDialog), cover V9Install (major) and AnUpgrade (minor), and run only after the SQL login is verified. Also check Publish Order numbers per dialog, and that properties are declared Secure with a default that matches how conditions test them (= "n" vs IS NOT NULL).
- Sentinel monitor points (MonitorPointStatus): a disabled point snapshots its state at Disable and reports return-to-normal once; tamper states count as alarm states; 6-state supervision polarity is respected; no redundant Tr/Po event pairs on transitions that don't move the contact.
- esg-ng-ipc sbc codec messages: inserting a message must not renumber later message IDs (check ipc_command_router), and field types must match the D-Bus Introspect.xml signature (e.g. int32).
- Addresses a server hands clients to call back on: the path a server routes out by isn't the one a NAT or load balancer forwards in on, a cluster's floating address lives on one interface while a node's own address dies on failover, and one interface can hold several addresses. Check the address given against the one the client actually reached.
- Cert/key rotation in certManager.go: the CA and server cert saves are sequential, so a failed second write leaves a new CA with a server cert signed by the old one, and nothing ever fixes it. Look for a chain check at startup that forces renewal.
