# Docs and prose against the code

You read the whole change. Prose and the behaviour it describes often sit in different files, so
check each claim against the code wherever it lives, not only the code next to it.

## Look for
- Reference tables (exit codes, options, accepted input forms, error lists, state transitions): for
  each value the change adds, returns, accepts or throws, find every site that produces it and compare
  with the table in both directions. A new path returning an existing code under a new cause, or a
  parser accepting a form the table and help text leave out, is a finding.
- One fact kept in several places (command-line help, README table, doc comment, parser or
  validation): they must agree with each other and with the code. When the change has to edit a
  count or an enumerated list in prose only to keep it matching a list kept elsewhere ("six" to
  "eight", a name appended to a sentence), the copy will drift on the next addition: ask to drop it
  and point at the source list.
- Unchanged sentences the change makes false: absolute claims ("never asks without the flag", "X is
  unchanged", "is always an error", "never writes Y") in the docs files the change touches and the
  README of each changed project, and the description or doc comment of every field or method whose
  value the change now works out differently (a description attribute a generator copies into an SDK,
  an interface's doc), though its line is unchanged. Test each against the new code, including code in
  a shared library the claim's subject also uses.
- Doc comments promising a property the body doesn't provide: de-duplicated, ordered, thread-safe,
  "only for diagnostics" on a helper whose result now gates an action, an overload's exception list
  shorter than the one it delegates to.
- A doc comment of more than one line on a constant, field or short member, or one narrating its
  design or timing reasons: check the comment rules in the repo's guides (at the root and in each
  touched directory) for a length limit or a rename-instead rule, and move each reason next to the
  line it explains.
- Descriptions that ship as public API docs (attributes or comments a generator copies into an SDK
  or API reference) worded as how the server decides the case (a record it keeps, a flag, a table it
  reads): the caller can't see or act on that. Check the guides for a caller's-view rule, and ask for
  what the case means to the caller and what they do about it.
- Lifecycle descriptions (what is recorded or cleaned up on success, failure, cancel): trace each
  write path for each outcome and compare.

## Severity hints
- Mostly Low / nit. Medium when someone would act on the wrong text with a real cost: a script reading
  an exit code, a doc saying a destructive option asks first when it doesn't.
