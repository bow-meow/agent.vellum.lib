# C++ (embedded Linux on i.MX93, and Windows services)

## Look for
- Raw `new`/`delete`, `malloc`/`free` where `unique_ptr`/containers fit; resources (FDs, sockets,
  D-Bus messages/refs, handles) not released on every error path.
- Data races between D-Bus/NATS callbacks and worker threads; missing locks around shared members.
- Undefined behaviour: signed overflow, out-of-bounds indexing, use-after-move, dangling references to
  temporaries, uninitialised members.
- Blocking calls in callbacks or on the main loop; unbounded buffers or queues.
- Integer width and endianness in protocol/firmware structs; `sizeof` on pointers.
- ABI: changing a struct or class layout used across shared libraries or IPC without rebuilding every
  consumer.
- Exceptions thrown across C APIs or thread boundaries.
- On Windows, `__try`/`__except(EXCEPTION_EXECUTE_HANDLER)` also catches C++ exceptions (code
  `0xE06D7363`), not only access violations: wrapped around a callback, it treats a recoverable
  `throw` from anything inside as a fault. Check what each step inside can throw and catch that first.
- A constructor that starts a thread, timer or callback before later statements that can throw: a
  constructor that throws never runs its destructor, so the work keeps running against an object
  being torn down. Start it as the constructor's last step, or stop it before rethrowing.
- In C++ (not C), a new `#define` for a constant value where a typed `const`/`constexpr` or an enum
  fits: the macro has no type and no scope.
- A failure or timeout branch reported only through a debug-only macro (`TRACE`, `ATLTRACE`,
  `assert`, `OutputDebugString` under `_DEBUG`) on a path the change makes reachable or more likely:
  release builds record nothing. Use the component's release logger.
- `TerminateThread` on a thread that can be inside the heap, the loader or a managed runtime: a lock
  it held stays held, and whatever runs after the kill (more teardown, a runtime drain, process exit)
  can hang. Check what runs after it, and whether a join moved earlier took its timeout kill with it.
- Arithmetic on a length, offset or count from a frame, file or peer before an allocation, copy or
  index: `a - b` with `b > a`, `count * size`, 64-bit narrowed to 32, a `-1` sentinel becoming a huge
  size. Check against the worst value the parser accepts, after headers, padding and terminators.
- Bytes, elements and wire units mixed between parse, check, allocation and copy: a bounds check in
  the same wrong unit as the allocation still overflows.
- Struct padding or partly filled buffers sent over the network or IPC, hashed or logged: the unset
  bytes leak memory contents.
- A value read twice from memory a peer can change (shared memory, DMA or IPC buffers): checked on the
  first read, used on the second. Copy it once, then check and use the copy.
- An owner freed while a callback, timer, iterator or cached raw pointer can still reach it. Every
  close, cancel and error path has to detach observers before the free, not only the normal path.
- A service running as SYSTEM or root that loads a library, plugin or helper by bare name, or from a
  path a lower-trust user can write: the search order lets that user's file load instead.

## Team history
- Firmware C style (esg-ng-core-m33, esg-ng-ipc): m_ prefix for module-scope variables (not s_), parenthesised return values, brackets around each operand of compound conditions, C-style comments, (void) in parameterless definitions, _t suffix on types, stdint types, camelCase variables and PascalCase functions, continuation lines indented parent+8.
- Magic numbers: in C firmware, UPPER_SNAKE_CASE #defines with a `u` suffix, or enums. In C++ (Windows services too), enums (e.g. transaction-processor state values that collide) or typed `const`/`constexpr` values, never a new #define. Use EL_COUNT() or MAX_*_8DC rather than raw sizeof arithmetic, sizeof(struct) rather than a parallel size constant, and PRINT_PORT() rather than `+ 1u`.
- Discarded return values: cast bool_t PAL/driver calls to (void) when ignored on purpose. In Windows services, check WaitForMultipleObjects for WAIT_TIMEOUT/WAIT_FAILED and log GetLastError().
- No dynamic allocation in FreeRTOS firmware or the IPC library: use fixed buffers or pools, and check shared storage is thread safe.
- Error paths that disabled something must restore it: a GPIO IRQ disabled before an SPI mutex take and never re-enabled on timeout; a level-triggered IRQ re-enabled only in the "pending" branch; txInProgress never cleared when the interrupt enable fails.
- ISR paths: keep debug output out of or minimal in ISRs; variables shared with an ISR must be volatile.
- SC16IS752 registers: the enhanced set is mapped while LCR=0xBF, so restore LCR before writing MCR/TCR/TLR, and don't rely on two register names sharing an address.
- esg-ng-core-linux events: fromArea/toArea belong in event->where (read back with Where()), not event->meta. Guard map lookups for required meta keys against end().
- Shared field-length constants (e.g. BulkRecordsetFieldLengths.h in the classic MFC plugin): check every field that uses a constant before widening it.
