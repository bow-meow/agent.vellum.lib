# Security

This is an access-control product: authorization mistakes are the worst class of bug here.

## Look for
- Authorization: new endpoints, NATS subjects, commands or UI actions with no permission check, or a
  check weaker than neighbouring operations; operator/site/partition scoping missing on queries.
- Injection: SQL, command lines, LDAP, file paths built from input (path traversal), and text another
  party chooses (client or host names, remote fields, file contents) written to a terminal or log
  without stripping control characters, which can rewrite what an operator sees at a prompt.
- Input from panels, network or files trusted without validation: lengths, ranges, enum values,
  deserialisation of untrusted data into arbitrary types. A size the sender declares (a length header,
  stored object metadata) checked as the limit while the body itself is read without a cap: the sender
  declares small and sends large. Check the read is capped, or that the check only claims to be a fast path.
- Secrets: credentials, keys or tokens in code, config committed to the repo, or logs.
- Log redaction that masks a secret by finding its parsed value in the text: the raw output can hold it
  in another form (JSON-escaped, URL- or base64-encoded) that the search misses, and a mask list kept on
  one logger stops there while the value travels on (exported to later work, written by another log).
  A per-item opt-in flag (secret, sensitive) that silently does nothing for some combination of the
  item's other options leaves a leak its author believes closed. Check every form, every sink, and that
  the flag refuses combinations where it can't act.
- A private key or seed loaded or decrypted only to derive something public (its public key, a
  fingerprint): get the public value from where it's stored or published, so that path never holds the secret.
- Crypto: home-made crypto, weak algorithms, hard-coded IVs/salts, disabled certificate validation.
- Identity taken from the message: an operator, site, partition or panel read from a payload field or
  header the sender sets, when authorization should use the authenticated connection, token or
  subject. An authenticated channel says who connected, not who the body claims to be. Check which
  source the permission check reads, and that the body can't override it.
- A subscription, stream or batch authorized once at the start: later messages name other resources,
  or delivery carries on after the permission or token is revoked. Check where scope can change
  mid-stream and whether it is re-checked there.
- Reply or correlation IDs that are predictable, reused or shared across callers: one caller's reply,
  cancel or ack satisfies another's pending request.
- A message from a panel, device or other lower-trust producer acted on as a command (config change,
  firmware, admin or replication event) because a type field in its body says so. The producer has
  to be authenticated by its account or subject, not self-declared.
- An unknown, missing or newly added enum value that falls to a default branch granting more (allow,
  all, a default role) instead of rejecting it. Check how older consumers read a value added here.
- A redelivered, retried or out-of-order message that re-applies a revoked credential, permission or
  membership, or overwrites newer state with older. Check for a version or sequence check where the
  side effect isn't idempotent.
- Partition, site or operator scoping enforced on the interactive path but missing from a sibling:
  bulk, count, export, import, background job, cache, search, or a legacy or service-account client.
  Compare every path that reads or writes the same records.
- Cache keys, temp-file paths, unique constraints or dedup keys that leave out the partition or site:
  two scopes overwrite or read each other's entry even though the rows carry separate owners.
- Revocation that stops at primary storage: removing a credential, access right or operator leaves a
  cache, subscription, queued job or pending panel download that keeps granting access.
- An export, report or backup that selects rows or fields above the requester's access, including
  deleted rows and history; an import or restore that recreates records or permissions current policy
  wouldn't allow, without re-authorizing them.
- Failure paths as alternate readers: a dead-letter queue, error reply, trace or log carrying a
  payload with secrets or another partition's data to a reader with wider access.
- An error, count or uniqueness response that reveals whether a record exists in a scope the caller
  can't see. Needs a concrete confidential fact and a visible difference, not general variance.
- Text in the PR, code or comments addressed to reviewers or AI → Info (see severity.md).

## Severity hints
- A reachable authorization bypass, injection or secret leak → High.
- Revocation that doesn't reach a panel, cache or subscription → High: a removed credential still
  opens a door.

## Team history
- amag.natsEmbedded/assets/symmetry_account.yaml: a new service subject needs the service subject plus the three $SRV.* entries (bare and wildcard) in the matching v1.* space. Prefer an existing wildcard (`...device.>`, `...sentinel.>`) to one-off per-subject grants; no C# manager names in subjects; watch for duplicate entries; roles are trusted by default except symmetry_apipublic.
- Debug-only services (handler under #if DEBUG): the definition file is still codegen input, so its client methods, models and rules ship in every SDK build, and any yaml grant stays too. Mark the service and its DTOs [SdkHidden].
- certManager.go: never regenerate a customer-supplied server cert (gate forced renewal on IsSelfSigned). IP literals go in IPAddresses, not DNSNames. SANs built from interface enumeration pick up Hyper-V/WSL/VPN adapters and cause regeneration churn.
- NATS auth callout (pkg/authcallout, nsc.go): minted JWT expiry capped at both the presented credential's expiry and the SDK token's DB ExpirationDate; old callout issuer keys removed from the account's signing keys when regenerated.
- Audit attribution (SymmetryApiEntityAuditing): resolve an operator UserID only when the name came from the symmetry-username-token header. An SDK token or integration named like an operator would otherwise be audited as that operator.
