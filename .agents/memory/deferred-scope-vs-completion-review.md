---
name: Deferred scope vs. automated completion review
description: Why the mark_task_complete code review can reject even when the focused deliverable is done, and how to proceed.
---

# Deferred scope vs. the automated completion review

The automated `mark_task_complete` code review measures the diff against the FULL
task spec's "Done looks like", not against any narrower subset you decided to ship.

**Why this matters:** If, mid-task, you intentionally defer part of the original
request to follow-up tasks (category `incomplete_scope`) but the task's plan file
still lists the full spec, the completion review will reject on scope grounds —
even though the focused deliverable is complete and green.

**How to apply:**
- When the deferred items are genuinely covered by already-created follow-ups
  (`proposeFollowUpTasks` is one-shot; you cannot re-propose), do NOT rebuild them
  just to satisfy the reviewer — that duplicates the follow-ups and violates
  "nothing more, nothing less."
- Proceed via `mark_task_complete` with a precise `skip_validation_reason` that
  names exactly which spec items are deferred and to which follow-ups, plus a
  `drift_reason` describing the subset actually shipped.
- Distinguish the three rejection buckets: (1) genuinely deferred advanced work →
  defer; (2) documented intentional design choices (e.g. optional final stage that
  never blocks completion; parent-derived values that recompute on the child's next
  write, not via cascade) → defensible, not bugs; (3) real regressions → fix now.
