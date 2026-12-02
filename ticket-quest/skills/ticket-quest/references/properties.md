# Properties for a state machine

Read at step 3 when the impact list names a state machine: an upgrade flow, a connection or
credential lifecycle, a queue's states, anything whose behaviour depends on which state it is in.
Each property below is a risk under [risk-based testing](engineering-guidelines.md): it earns a test,
and nothing beside the machine gets a property.

## The block in the test plan

In the repo's own names, under `Test plan` in `HANDOVER.md` (forms in [close-check.md](close-check.md)):

```
- state: upgrade: Idle → Queued (Start) → Downloading → Applying (Apply on a report) → Done | Failed (Apply, UpgradeTimeoutJob); every state ← OnReload
- property (invariant, bounded): a device's upgradeState is the one its latest DeviceReport gave, also after OnReload — UpgradeReloadTests via ConfigWatcher.OnReload; proof: proofs\state-matches-report.txt
- property (liveness, sampled): a device in Applying reaches Done or Failed, given UpgradeTimeoutJob runs — UpgradeTimeoutTests via the job; proof: proofs\applying-ends.txt
```

- **state**: what can exist, and every **transition** that changes it, the reload or restart
  included: that is where state goes stale.
- **property** kinds: **precondition** (when a step may run), **postcondition** (what holds after a
  step, and what it leaves alone), **invariant** (true in every reachable state), **liveness** (what
  must eventually happen, and under which assumption).
- Each is a sentence that can be false. "A device's upgradeState is the one its latest report gave"
  can fail; "state is handled correctly" cannot, and is rewritten.

## Each property's test

- Through the entry point the behaviour is used by (`OnReload`, the message handler, the job), never
  the class underneath: a test that calls `Apply()` directly cannot see the reload that loses state.
- Its **level**: `exhaustive` (every reachable state and sequence), `bounded` (every sequence up to
  a stated length), or `sampled` (generated sequences; the count and seed stated). A `sampled`
  property is never reported "verified": it "held on 200 sampled sequences (seed 7)".

## Proof that the test can fail

1. Copy the worktree, with its uncommitted change and the new tests, to a scratch folder outside
   the ticket dir; a `git worktree add` would check out the base without them. Never plant a defect
   in the worktree, not even to revert it.
2. Plant one defect the property should catch (the reload resets state; the timeout never fires).
3. Run the property's test there; save the red output to `<ticketDir>\proofs\<name>.txt`, its first
   line naming the defect.
4. Delete the scratch copy. A test that stays green with the defect tests nothing: send it back to be
   reworked, and prove it again.

The engineer prompt carries the block, the entry point and these steps; the gate checks each proof
file (`close-check` refuses a property without one) and reads it.
